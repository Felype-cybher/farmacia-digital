import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

const coverageEnabled = process.env.E2E_COVERAGE === "1";
const coverageDir = path.resolve("coverage/.playwright");

interface SourceMap {
  version: number;
  sources: string[];
  mappings: string;
  names?: string[];
  sourcesContent?: Array<string | null>;
  file?: string;
  sourceRoot?: string;
}

interface StoredScript {
  url: string;
  source: string;
  sourceMap: SourceMap | null;
  functions: unknown[];
}

function decodeSourceMap(spec: string): SourceMap | null {
  const comma = spec.indexOf(",");
  if (!spec.startsWith("data:") || comma < 0) return null;
  const meta = spec.slice(0, comma);
  const data = spec.slice(comma + 1);
  const json = meta.includes(";base64")
    ? Buffer.from(data, "base64").toString("utf8")
    : decodeURIComponent(data);
  return JSON.parse(json) as SourceMap;
}

async function sourceMapFor(page: Page, url: string, source: string): Promise<SourceMap | null> {
  const match = source.match(/[#@]\s*sourceMappingURL=(\S+)/);
  if (!match) return null;
  const spec = match[1];
  if (spec.startsWith("data:")) return decodeSourceMap(spec);
  const response = await page.request.get(new URL(spec, url).href);
  if (!response.ok()) return null;
  return await response.json() as SourceMap;
}

function isAppSource(url: string) {
  if (!url.includes("/src/")) return false;
  if (url.includes("/node_modules/") || url.includes("/@fs/")) return false;
  return /\.(tsx?|jsx?|mjs|cjs)(\?|$)/.test(url);
}

export const test = base.extend({
  page: async ({ page }, runTest, testInfo) => {
    if (!coverageEnabled) {
      await runTest(page);
      return;
    }

    await page.coverage.startJSCoverage({
      resetOnNavigation: false,
      reportAnonymousScripts: false,
    });

    let testError: unknown;
    try {
      await runTest(page);
    } catch (error) {
      testError = error;
    }

    let coverageError: unknown;
    try {
      const raw = await page.coverage.stopJSCoverage();
      const scripts: StoredScript[] = [];
      for (const entry of raw) {
        if (!entry.source || !isAppSource(entry.url)) continue;
        scripts.push({
          url: entry.url,
          source: entry.source,
          sourceMap: await sourceMapFor(page, entry.url, entry.source),
          functions: entry.functions,
        });
      }
      await mkdir(coverageDir, { recursive: true });
      const name = `${testInfo.workerIndex}-${testInfo.testId}.json`;
      await writeFile(path.join(coverageDir, name), JSON.stringify(scripts));
    } catch (error) {
      coverageError = error;
    }

    if (testError) throw testError;
    if (coverageError) throw coverageError;
  },
});

export { expect };
export type { Page };
