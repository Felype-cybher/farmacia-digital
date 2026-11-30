import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseAstAsync } from "vite";
import convert from "ast-v8-to-istanbul";
import { createCoverageMap } from "@vitest/istanbul-lib-coverage";
import { createAsync, createContext } from "@vitest/istanbul-lib-report";
import {
  assertEligibleFiles,
  assertUniqueBranches,
  branchArms,
  isProductionSource,
  isSonarLcovPath,
  mergeByLocation,
} from "./coverage-merge.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vitestDir = path.join(root, "coverage/.vitest");
const playwrightDir = path.join(root, "coverage/.playwright");
const reportFile = path.join(root, "coverage/lcov.info");

function run(command, args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} terminou com código ${code}`));
    });
  });
}

async function listEligibleSources() {
  const files = [];
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(full);
      else files.push(path.relative(root, full).split(path.sep).join("/"));
    }
  }
  await walk(path.join(root, "src"));
  return files.filter(isProductionSource).sort();
}

function toRelative(filePath) {
  let absolute = filePath;
  if (absolute.startsWith("file://")) absolute = fileURLToPath(absolute);
  absolute = absolute.split("?")[0];
  if (!path.isAbsolute(absolute)) absolute = path.resolve(root, absolute);
  const relative = path.relative(root, absolute).split(path.sep).join("/");
  return isProductionSource(relative) ? relative : null;
}

function scriptFile(scriptUrl) {
  const pathname = decodeURIComponent(new URL(scriptUrl).pathname).split("?")[0];
  const marker = pathname.lastIndexOf("/src/");
  if (marker < 0) return null;
  return path.join(root, pathname.slice(marker + 1));
}

function resolveSource(source, scriptUrl) {
  if (!source) return null;
  if (source.startsWith("file://")) return fileURLToPath(source);
  if (path.isAbsolute(source)) return source;
  let resolved;
  try {
    resolved = new URL(source, scriptUrl);
  } catch {
    return path.resolve(root, source);
  }
  if (resolved.protocol === "file:") return fileURLToPath(resolved);
  const pathname = decodeURIComponent(resolved.pathname);
  const marker = pathname.lastIndexOf("/src/");
  if (marker >= 0) return path.join(root, pathname.slice(marker + 1));
  return path.resolve(root, source);
}

function rekey(coverageData) {
  const source = createCoverageMap(coverageData);
  const output = createCoverageMap({});
  for (const file of source.files()) {
    const relative = toRelative(file);
    if (!relative) continue;
    const data = source.fileCoverageFor(file).toJSON();
    data.path = relative;
    output.addFileCoverage(data);
  }
  return output;
}

async function loadVitestMap() {
  const raw = JSON.parse(await readFile(path.join(vitestDir, "coverage-final.json"), "utf8"));
  return rekey(raw);
}

async function loadPlaywrightMap() {
  const output = createCoverageMap({});
  let entries;
  try {
    entries = await readdir(playwrightDir);
  } catch {
    throw new Error("Nenhuma cobertura do Playwright foi coletada.");
  }
  const files = entries.filter((entry) => entry.endsWith(".json"));
  if (files.length === 0) throw new Error("Nenhuma cobertura do Playwright foi coletada.");

  let converted = 0;
  let skipped = 0;
  for (const file of files) {
    const scripts = JSON.parse(await readFile(path.join(playwrightDir, file), "utf8"));
    for (const script of scripts) {
      if (!script.sourceMap || !Array.isArray(script.functions) || script.functions.length === 0) {
        skipped += 1;
        continue;
      }
      const scriptPath = scriptFile(script.url);
      if (!scriptPath) {
        skipped += 1;
        continue;
      }
      const sourceMap = {
        ...script.sourceMap,
        sources: script.sourceMap.sources.map((source) => resolveSource(source, script.url)),
      };
      const ast = await parseAstAsync(script.source);
      const mapped = await convert({
        code: script.source,
        sourceMap,
        ast,
        coverage: { url: pathToFileURL(scriptPath).href, functions: script.functions },
      });
      output.merge(rekey(mapped));
      converted += 1;
    }
  }
  if (converted === 0) {
    throw new Error("Os source maps do Playwright não geraram cobertura de código de produção.");
  }
  console.log(`Playwright: ${converted} scripts convertidos, ${skipped} ignorados.`);
  return output;
}

function lineCoverage(map, file) {
  return map.fileCoverageFor(file).getLineCoverage();
}

function compare(vitestMap, playwrightMap, combined) {
  const files = combined.files().sort();
  let lines = { total: 0, vitest: 0, playwright: 0, combined: 0 };
  let branches = { total: 0, vitest: 0, playwright: 0, combined: 0 };
  let linesHitByBoth = 0;
  let branchesInBoth = 0;
  let branchesOnlyVitest = 0;
  let branchesOnlyPlaywright = 0;

  for (const file of files) {
    const mergedFile = combined.fileCoverageFor(file);
    const mergedLines = lineCoverage(combined, file);
    const vitestLines = vitestMap.files().includes(file) ? lineCoverage(vitestMap, file) : {};
    const playwrightLines = playwrightMap.files().includes(file) ? lineCoverage(playwrightMap, file) : {};
    const union = new Set([
      ...Object.keys(vitestLines),
      ...Object.keys(playwrightLines),
    ]);
    if (union.size > 0 && Object.keys(mergedLines).length !== union.size) {
      throw new Error(`A união de linhas de ${file} duplicou ou perdeu medições.`);
    }

    for (const line of Object.keys(mergedLines)) {
      const vitestHits = vitestLines[line] ?? 0;
      const playwrightHits = playwrightLines[line] ?? 0;
      const mergedHits = mergedLines[line] ?? 0;
      lines.total += 1;
      if (mergedHits > 0) lines.combined += 1;
      if (vitestHits > 0) lines.vitest += 1;
      if (playwrightHits > 0) lines.playwright += 1;
      if (vitestHits > 0 && playwrightHits > 0) linesHitByBoth += 1;
      if (mergedHits < Math.max(vitestHits, playwrightHits) || mergedHits > vitestHits + playwrightHits) {
        throw new Error(
          `A linha ${file}:${line} não uniu as execuções (vitest=${vitestHits}, playwright=${playwrightHits}, unido=${mergedHits}).`,
        );
      }
    }

    const vitestBranchHits = vitestMap.files().includes(file)
      ? branchArms(vitestMap.fileCoverageFor(file))
      : new Map();
    const playwrightBranchHits = playwrightMap.files().includes(file)
      ? branchArms(playwrightMap.fileCoverageFor(file))
      : new Map();
    const mergedBranchHits = branchArms(mergedFile);
    const branchUnion = new Set([...vitestBranchHits.keys(), ...playwrightBranchHits.keys()]);
    if (branchUnion.size !== mergedBranchHits.size) {
      const missing = [...branchUnion].filter((key) => !mergedBranchHits.has(key)).slice(0, 6);
      const extra = [...mergedBranchHits.keys()].filter((key) => !branchUnion.has(key)).slice(0, 6);
      throw new Error(
        `As condições de ${file} foram duplicadas ou perdidas na união (${branchUnion.size} -> ${mergedBranchHits.size}). Ausentes: ${missing.join(", ") || "nenhuma"}. Extras: ${extra.join(", ") || "nenhuma"}.`,
      );
    }
    for (const key of branchUnion) {
      const vitestHits = vitestBranchHits.get(key) ?? 0;
      const playwrightHits = playwrightBranchHits.get(key) ?? 0;
      const mergedHits = mergedBranchHits.get(key) ?? 0;
      branches.total += 1;
      if (vitestHits > 0) branches.vitest += 1;
      if (playwrightHits > 0) branches.playwright += 1;
      if (mergedHits > 0) branches.combined += 1;
      if (vitestBranchHits.has(key) && playwrightBranchHits.has(key)) branchesInBoth += 1;
      else if (vitestBranchHits.has(key)) branchesOnlyVitest += 1;
      else branchesOnlyPlaywright += 1;
      if (mergedHits !== vitestHits + playwrightHits) {
        throw new Error(
          `A condição ${file} ${key} não somou as execuções (vitest=${vitestHits}, playwright=${playwrightHits}, unido=${mergedHits}).`,
        );
      }
    }
  }

  if (linesHitByBoth === 0) {
    throw new Error("Nenhuma linha de produção foi coberta pelos dois relatórios ao mesmo tempo.");
  }
  return {
    files: files.length,
    lines,
    branches,
    linesHitByBoth,
    branchesInBoth,
    branchesOnlyVitest,
    branchesOnlyPlaywright,
  };
}

function percent(covered, total) {
  if (total === 0) return "0.00%";
  return `${((covered / total) * 100).toFixed(2)}%`;
}

async function validateReport() {
  const lcov = await readFile(reportFile, "utf8");
  const sections = lcov.split("end_of_record").map((section) => section.trim()).filter(Boolean);
  const seen = new Set();
  for (const section of sections) {
    const sourceFile = section.match(/^SF:(.+)$/m)?.[1];
    if (!sourceFile) throw new Error("Registro LCOV sem SF.");
    if (seen.has(sourceFile)) throw new Error(`Caminho duplicado no LCOV: ${sourceFile}`);
    seen.add(sourceFile);
    if (!isSonarLcovPath(sourceFile)) {
      throw new Error(`Caminho incompatível com o SonarQube: ${sourceFile}`);
    }
    const source = await readFile(path.join(root, sourceFile), "utf8");
    const lineCount = source.split("\n").length;
    for (const match of section.matchAll(/^(?:DA|BRDA):(\d+),/gm)) {
      const line = Number(match[1]);
      if (line < 1 || line > lineCount) {
        throw new Error(`${sourceFile} aponta a linha ${line}, mas o arquivo tem ${lineCount}.`);
      }
    }
  }
  if (seen.size === 0) throw new Error("O LCOV final não contém arquivos.");
  return seen.size;
}

async function main() {
  const mergeOnly = process.argv.includes("--merge-only");
  if (!mergeOnly) {
    await rm(vitestDir, { recursive: true, force: true });
    await rm(playwrightDir, { recursive: true, force: true });
    await rm(reportFile, { force: true });
    await mkdir(path.join(root, "coverage"), { recursive: true });

    const vitest = path.join(root, "node_modules/.bin/vitest");
    const playwright = path.join(root, "node_modules/.bin/playwright");
    await run(vitest, [
      "run",
      "--coverage",
      "--coverage.reporter=json",
      "--coverage.reportsDirectory=coverage/.vitest",
    ]);
    await run(playwright, ["test"], { E2E_COVERAGE: "1" });
  }

  const vitestMap = await loadVitestMap();
  const playwrightMap = await loadPlaywrightMap();
  assertUniqueBranches(vitestMap);
  assertUniqueBranches(playwrightMap);
  const combined = mergeByLocation(vitestMap, playwrightMap);
  const eligible = await listEligibleSources();
  assertEligibleFiles(combined, eligible);

  const context = createContext({ dir: path.join(root, "coverage"), coverageMap: combined });
  const report = await createAsync("lcovonly", { file: "lcov.info", projectRoot: root });
  report.execute(context);

  const files = await validateReport();
  const comparison = compare(vitestMap, playwrightMap, combined);
  console.log("\nCobertura sobre o mesmo conjunto de arquivos de produção");
  console.log(`Arquivos no LCOV: ${files}`);
  console.log(`Linhas      Vitest ${comparison.lines.vitest}/${comparison.lines.total} (${percent(comparison.lines.vitest, comparison.lines.total)}) | Playwright ${comparison.lines.playwright}/${comparison.lines.total} (${percent(comparison.lines.playwright, comparison.lines.total)}) | Combinado ${comparison.lines.combined}/${comparison.lines.total} (${percent(comparison.lines.combined, comparison.lines.total)})`);
  console.log(`Condições   Vitest ${comparison.branches.vitest}/${comparison.branches.total} (${percent(comparison.branches.vitest, comparison.branches.total)}) | Playwright ${comparison.branches.playwright}/${comparison.branches.total} (${percent(comparison.branches.playwright, comparison.branches.total)}) | Combinado ${comparison.branches.combined}/${comparison.branches.total} (${percent(comparison.branches.combined, comparison.branches.total)})`);
  console.log(`Condições presentes nos dois mapas: ${comparison.branchesInBoth}; só Vitest: ${comparison.branchesOnlyVitest}; só Playwright: ${comparison.branchesOnlyPlaywright}`);
  console.log(`Relatório: ${path.relative(root, reportFile)}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
