import { test, describe, expect, mock, beforeEach } from "bun:test";

let capturedSqls: string[] = [];
let capturedParamsList: Record<string, unknown>[] = [];

function resetCaptures() {
  capturedSqls = [];
  capturedParamsList = [];
}

mock.module("../src/db", () => ({
  getDb: () => {
    const queryFn = mock((sql: string) => {
      capturedSqls.push(sql);
      return {
        all: mock((params: Record<string, unknown>) => {
          capturedParamsList.push(params);
          return [];
        }),
        get: mock((params: Record<string, unknown>) => {
          capturedParamsList.push(params);
          return { n: 0 };
        }),
      };
    });
    return {
      db: { query: queryFn, exec: mock(() => {}) },
      info: { path: ":memory:", source: "env" as const },
    };
  },
  closeDb: () => {},
  resolveDbPath: () => ({ path: ":memory:", source: "env" as const }),
}));

import { listSessions } from "../src/api/sessions";

function buildUrl(params: Record<string, string>): string {
  const u = new URL("http://localhost/api/sessions");
  for (const [k, v] of Object.entries(params)) {
    u.searchParams.set(k, v);
  }
  return u.toString();
}

function getLastRowParams(): Record<string, unknown> {
  return capturedParamsList[capturedParamsList.length - 2] ?? {};
}

function lastSql(): string {
  return capturedSqls[capturedSqls.length - 2] ?? "";
}

describe("listSessions", () => {
  beforeEach(() => {
    resetCaptures();
  });

  test("no params uses defaults limit=50 offset=0", () => {
    const req = new Request(buildUrl({}));
    listSessions(req, {});
    const params = getLastRowParams();
    expect(params.$limit).toBe(50);
    expect(params.$offset).toBe(0);
  });

  test("search parameter builds LIKE clause", () => {
    const req = new Request(buildUrl({ search: "myproject" }));
    listSessions(req, {});
    const params = getLastRowParams();
    expect(params.$search).toBe("%myproject%");
    const sql = lastSql();
    expect(sql).toContain("LIKE $search");
  });

  test("directory parameter builds equality clause", () => {
    const req = new Request(buildUrl({ directory: "/home/user/proj" }));
    listSessions(req, {});
    const params = getLastRowParams();
    expect(params.$directory).toBe("/home/user/proj");
    const sql = lastSql();
    expect(sql).toContain("s.directory = $directory");
  });

  test("project_id parameter builds equality clause", () => {
    const req = new Request(buildUrl({ project_id: "abc123" }));
    listSessions(req, {});
    const params = getLastRowParams();
    expect(params.$projectId).toBe("abc123");
    const sql = lastSql();
    expect(sql).toContain("s.project_id = $projectId");
  });

  test("parent_only=1 builds IS NULL clause", () => {
    const req = new Request(buildUrl({ parent_only: "1" }));
    listSessions(req, {});
    const sql = lastSql();
    expect(sql).toContain("s.parent_id IS NULL");
  });

  test("limit boundary: limit=0 clamped to 1", () => {
    const req = new Request(buildUrl({ limit: "0" }));
    listSessions(req, {});
    const params = getLastRowParams();
    expect(params.$limit).toBe(1);
  });

  test("limit boundary: limit=9999 clamped to 500", () => {
    const req = new Request(buildUrl({ limit: "9999" }));
    listSessions(req, {});
    const params = getLastRowParams();
    expect(params.$limit).toBe(500);
  });

  test("offset boundary: offset=-1 clamped to 0", () => {
    const req = new Request(buildUrl({ offset: "-1" }));
    listSessions(req, {});
    const params = getLastRowParams();
    expect(params.$offset).toBe(0);
  });

  test("combined params build multiple WHERE clauses", () => {
    const req = new Request(buildUrl({ search: "test", directory: "/dir", parent_only: "1" }));
    listSessions(req, {});
    const sql = lastSql();
    expect(sql).toContain("LIKE $search");
    expect(sql).toContain("s.directory = $directory");
    expect(sql).toContain("s.parent_id IS NULL");
    expect(sql).toContain("AND");
  });
});
