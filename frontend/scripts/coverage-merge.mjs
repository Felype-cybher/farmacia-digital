import { createCoverageMap } from "@vitest/istanbul-lib-coverage";

export function isProductionSource(relativePath) {
  if (!relativePath.startsWith("src/")) return false;
  if (relativePath.startsWith("src/test/")) return false;
  if (relativePath.includes("/__mocks__/")) return false;
  if (relativePath.endsWith(".d.ts")) return false;
  if (/\.(test|spec|mock)\.[cm]?tsx?$/.test(relativePath)) return false;
  return relativePath.endsWith(".ts") || relativePath.endsWith(".tsx");
}

export function isSonarLcovPath(sourceFile) {
  if (!sourceFile || sourceFile.startsWith("/") || /^[A-Za-z]:/.test(sourceFile)) return false;
  if (sourceFile.includes("\\") || sourceFile.startsWith("./") || sourceFile.includes("..")) return false;
  return isProductionSource(sourceFile);
}

export function locationKey(location) {
  const column = (value) => value === undefined || value === null || value === Infinity ? "*" : value;
  return [
    location.start?.line ?? "",
    column(location.start?.column),
    location.end?.line ?? "",
    column(location.end?.column),
  ].join(":");
}

export function startKey(location) {
  const column = location?.start?.column;
  const normalized = column === undefined || column === null || !Number.isFinite(column) ? "*" : column;
  return `${location?.start?.line ?? "*"}:${normalized}`;
}

export function branchKey(branch) {
  const arms = (branch.locations ?? []).map((location) => startKey(location)).join(",");
  return `${branch.type}|${startKey(branch.loc ?? {})}|${arms}`;
}

export function branchArms(fileCoverage) {
  const data = fileCoverage.toJSON();
  const hits = new Map();
  for (const [id, branch] of Object.entries(data.branchMap ?? {})) {
    const key = branchKey(branch);
    (branch.locations ?? []).forEach((_, index) => {
      const arm = `${key}#${index}`;
      hits.set(arm, (hits.get(arm) ?? 0) + (data.b[id]?.[index] ?? 0));
    });
  }
  return hits;
}

export function assertUniqueBranches(map) {
  for (const file of map.files()) {
    const data = map.fileCoverageFor(file).toJSON();
    const seen = new Set();
    for (const branch of Object.values(data.branchMap ?? {})) {
      const key = branchKey(branch);
      if (seen.has(key)) {
        throw new Error(`Colisão de condição em ${file}: ${key}`);
      }
      seen.add(key);
    }
  }
}

export function assertEligibleFiles(map, files) {
  const present = new Set(map.files());
  const missing = files.filter((file) => !present.has(file));
  if (missing.length > 0) {
    throw new Error(`Arquivos de produção ausentes na cobertura: ${missing.join(", ")}`);
  }
}

export function mergeByLocation(baseMap, extraMap) {
  assertUniqueBranches(baseMap);
  assertUniqueBranches(extraMap);
  const combined = createCoverageMap(JSON.parse(JSON.stringify(baseMap)));
  for (const file of extraMap.files()) {
    const extra = extraMap.fileCoverageFor(file).toJSON();
    if (!combined.files().includes(file)) {
      combined.addFileCoverage(JSON.parse(JSON.stringify(extra)));
      continue;
    }
    const base = combined.fileCoverageFor(file).toJSON();
    mergeCountedMap(base, extra, "statementMap", "s", (location) => locationKey(location));
    mergeCountedMap(base, extra, "fnMap", "f", (fn) => `${fn.name}|${startKey(fn.loc ?? fn.decl ?? {})}`);
    mergeBranches(base, extra);
  }
  assertUniqueBranches(combined);
  return combined;
}

function mergeCountedMap(base, extra, mapName, hitsName, keyFor) {
  const index = new Map();
  for (const [id, value] of Object.entries(base[mapName])) index.set(keyFor(value), id);
  let next = Object.keys(base[mapName]).length;
  for (const [id, value] of Object.entries(extra[mapName] ?? {})) {
    const key = keyFor(value);
    const existing = index.get(key);
    if (existing !== undefined) {
      base[hitsName][existing] = (base[hitsName][existing] ?? 0) + (extra[hitsName][id] ?? 0);
    } else {
      const newId = String(next++);
      base[mapName][newId] = value;
      base[hitsName][newId] = extra[hitsName][id] ?? 0;
      index.set(key, newId);
    }
  }
}

function mergeBranches(base, extra) {
  const index = new Map();
  for (const [id, branch] of Object.entries(base.branchMap)) index.set(branchKey(branch), id);
  let next = Object.keys(base.branchMap).length;
  for (const [id, branch] of Object.entries(extra.branchMap ?? {})) {
    const key = branchKey(branch);
    const existing = index.get(key);
    if (existing !== undefined) {
      const current = base.b[existing] ?? [];
      const incoming = extra.b[id] ?? [];
      if (current.length !== incoming.length) {
        throw new Error(`Condição com número de ramos diferente: ${key}`);
      }
      base.b[existing] = current.map((hits, arm) => (hits ?? 0) + (incoming[arm] ?? 0));
    } else {
      const newId = String(next++);
      base.branchMap[newId] = branch;
      base.b[newId] = [...(extra.b[id] ?? [])];
      index.set(key, newId);
    }
  }
}
