import { createCoverageMap } from "@vitest/istanbul-lib-coverage";
import { describe, expect, it } from "vitest";
import {
  assertEligibleFiles,
  assertUniqueBranches,
  isSonarLcovPath,
  mergeByLocation,
} from "./coverage-merge.mjs";

function location(startLine: number, startColumn: number, endLine: number, endColumn: number | null = null) {
  return {
    start: { line: startLine, column: startColumn },
    end: { line: endLine, column: endColumn },
  };
}

function statement(startLine: number, startColumn: number, endLine: number, endColumn: number | null, hits: number) {
  return {
    loc: location(startLine, startColumn, endLine, endColumn),
    hits,
  };
}

function branch(line: number, column: number, endLine: number, hits: number[]) {
  return {
    loc: location(line, column, endLine, null),
    type: "if",
    line,
    locations: [
      location(line, column, line, null),
      location(line + 1, column + 2, endLine, null),
    ],
    hits,
  };
}

function fileCoverage(path: string, statements: ReturnType<typeof statement>[], branches: ReturnType<typeof branch>[]) {
  const statementMap: Record<string, unknown> = {};
  const statementHits: Record<string, number> = {};
  statements.forEach((entry, index) => {
    statementMap[index] = entry.loc;
    statementHits[index] = entry.hits;
  });
  const branchMap: Record<string, unknown> = {};
  const branchHits: Record<string, number[]> = {};
  branches.forEach((entry, index) => {
    branchMap[index] = {
      loc: entry.loc,
      type: entry.type,
      line: entry.line,
      locations: entry.locations,
    };
    branchHits[index] = entry.hits;
  });
  return {
    path,
    statementMap,
    s: statementHits,
    fnMap: {},
    f: {},
    branchMap,
    b: branchHits,
  };
}

function mapOf(...files: ReturnType<typeof fileCoverage>[]) {
  return createCoverageMap(Object.fromEntries(files.map((file) => [file.path, file])));
}

describe("unificação da cobertura", () => {
  it("soma execuções da mesma declaração e conserva uma declaração diferente", () => {
    const merged = mergeByLocation(
      mapOf(fileCoverage("src/App.tsx", [statement(4, 2, 4, 8, 2), statement(8, 2, 8, 6, 1)], [])),
      mapOf(fileCoverage("src/App.tsx", [statement(4, 2, 4, 8, 3)], [])),
    );
    const data = merged.fileCoverageFor("src/App.tsx").toJSON();
    expect(Object.values(data.s).sort()).toEqual([1, 5]);
  });

  it("soma a mesma condição quando só a linha final diverge", () => {
    const merged = mergeByLocation(
      mapOf(fileCoverage("src/App.tsx", [], [branch(10, 4, 12, [2, 0])])),
      mapOf(fileCoverage("src/App.tsx", [], [branch(10, 4, 14, [0, 3])])),
    );
    const data = merged.fileCoverageFor("src/App.tsx").toJSON();
    expect(Object.keys(data.branchMap)).toHaveLength(1);
    expect(Object.values(data.b)).toEqual([[2, 3]]);
  });

  it("não une condições com colunas iniciais diferentes", () => {
    const merged = mergeByLocation(
      mapOf(fileCoverage("src/App.tsx", [], [branch(10, 2, 12, [4, 0])])),
      mapOf(fileCoverage("src/App.tsx", [], [branch(10, 8, 12, [0, 5])])),
    );
    const data = merged.fileCoverageFor("src/App.tsx").toJSON();
    expect(Object.values(data.b)).toEqual([[4, 0], [0, 5]]);
  });

  it("não marca como coberto o ramo de outra condição", () => {
    const merged = mergeByLocation(
      mapOf(fileCoverage("src/App.tsx", [], [
        branch(10, 2, 12, [1, 0]),
        branch(20, 2, 22, [0, 0]),
      ])),
      mapOf(fileCoverage("src/App.tsx", [], [branch(30, 2, 32, [7, 1])])),
    );
    const data = merged.fileCoverageFor("src/App.tsx").toJSON();
    expect(data.b[1]).toEqual([0, 0]);
    expect(data.b[0]).toEqual([1, 0]);
  });

  it("rejeita duas condições distintas com a mesma identidade no mesmo arquivo", () => {
    const coverage = mapOf(fileCoverage("src/App.tsx", [], [
      branch(10, 4, 12, [1, 0]),
      branch(10, 4, 18, [0, 1]),
    ]));
    expect(() => assertUniqueBranches(coverage)).toThrow(/Colisão de condição/);
    expect(() => mergeByLocation(coverage, mapOf())).toThrow(/Colisão de condição/);
  });

  it("conserva um arquivo nunca executado e seus acertos zerados", () => {
    const merged = mergeByLocation(
      mapOf(fileCoverage("src/lib/supabase.ts", [statement(3, 0, 3, 10, 0)], [])),
      mapOf(fileCoverage("src/App.tsx", [statement(1, 0, 1, 4, 2)], [])),
    );
    expect(merged.files().sort()).toEqual(["src/App.tsx", "src/lib/supabase.ts"]);
    expect(merged.fileCoverageFor("src/lib/supabase.ts").toJSON().s[0]).toBe(0);
    expect(() => assertEligibleFiles(merged, ["src/App.tsx", "src/lib/supabase.ts", "src/types/index.ts"]))
      .toThrow(/src\/types\/index.ts/);
  });
});

describe("caminhos do LCOV para o SonarQube", () => {
  it("aceita o caminho relativo usado por sonar.sources=src", () => {
    expect(isSonarLcovPath("src/pages/Login.tsx")).toBe(true);
    expect(isSonarLcovPath("src/types/index.ts")).toBe(true);
  });

  it("rejeita caminhos absolutos, prefixo do repositório e separador invertido", () => {
    expect(isSonarLcovPath("/home/app/frontend/src/App.tsx")).toBe(false);
    expect(isSonarLcovPath("frontend/src/App.tsx")).toBe(false);
    expect(isSonarLcovPath("src\\App.tsx")).toBe(false);
    expect(isSonarLcovPath("./src/App.tsx")).toBe(false);
    expect(isSonarLcovPath("src/App.test.tsx")).toBe(false);
  });
});
