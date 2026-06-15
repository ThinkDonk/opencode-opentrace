import { test, describe, expect, mock, beforeEach } from "bun:test";

let sessionExists = true;
let mockPartRows: unknown[] = [];

function resetState() {
  sessionExists = true;
  mockPartRows = [];
}

mock.module("../src/db", () => ({
  getDb: () => {
    const queryFn = mock((sql: string) => {
      return {
        all: mock(() => {
          if (sql.includes("FROM part")) return mockPartRows;
          return [];
        }),
        get: mock(() => {
          if (sql.includes("FROM session WHERE id")) {
            return sessionExists ? { n: 1 } : null;
          }
          return null;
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

import { getSteps } from "../src/api/steps";

function makeReq(): Request {
  return new Request("http://localhost/api/sessions/s1/steps");
}

describe("getSteps", () => {
  beforeEach(() => {
    resetState();
  });

  test("session not found returns 404", () => {
    sessionExists = false;
    const res = getSteps(makeReq(), { id: "s-nope" }) as Response;
    expect(res.status).toBe(404);
    expect(res.json()).resolves.toEqual({ error: "session not found" });
  });

  test("step-start paired with step-finish has duration_ms", () => {
    sessionExists = true;
    mockPartRows = [
      {
        id: "p1",
        message_id: "m1",
        session_id: "s1",
        time_created: 1000,
        time_updated: 1000,
        data: JSON.stringify({ type: "step-start" }),
      },
      {
        id: "p2",
        message_id: "m1",
        session_id: "s1",
        time_created: 1500,
        time_updated: 1500,
        data: JSON.stringify({ type: "step-finish", reason: "done", cost: 0.01 }),
      },
    ];
    const res = getSteps(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{
      steps: { duration_ms: number; reason: string | null; time_start: number; time_end: number | null }[];
    }>;
    expect(body).resolves.toMatchObject({
      steps: [
        {
          duration_ms: 500,
          reason: "done",
          time_start: 1000,
          time_end: 1500,
        },
      ],
    });
  });

  test("step-start without step-finish is incomplete", () => {
    sessionExists = true;
    mockPartRows = [
      {
        id: "p1",
        message_id: "m1",
        session_id: "s1",
        time_created: 1000,
        time_updated: 1000,
        data: JSON.stringify({ type: "step-start" }),
      },
    ];
    const res = getSteps(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{
      steps: { duration_ms: number | null; reason: string | null; time_end: number | null }[];
    }>;
    expect(body).resolves.toMatchObject({
      steps: [
        {
          duration_ms: null,
          reason: "incomplete",
          time_end: null,
        },
      ],
    });
  });

  test("tool part within step time window is associated", () => {
    sessionExists = true;
    mockPartRows = [
      {
        id: "p-start",
        message_id: "m1",
        session_id: "s1",
        time_created: 1000,
        time_updated: 1000,
        data: JSON.stringify({ type: "step-start" }),
      },
      {
        id: "p-tool",
        message_id: "m1",
        session_id: "s1",
        time_created: 1200,
        time_updated: 1200,
        data: JSON.stringify({
          type: "tool",
          tool: "read_file",
          callID: "call-123",
          state: { status: "completed" },
        }),
      },
      {
        id: "p-finish",
        message_id: "m1",
        session_id: "s1",
        time_created: 1500,
        time_updated: 1500,
        data: JSON.stringify({ type: "step-finish" }),
      },
    ];
    const res = getSteps(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{
      steps: { tool_calls: { name: string; status: string; callID: string }[] }[];
    }>;
    expect(body).resolves.toMatchObject({
      steps: [
        {
          tool_calls: [
            { name: "read_file", status: "completed", callID: "call-123" },
          ],
        },
      ],
    });
  });

  test("tool part outside step time window is excluded", () => {
    sessionExists = true;
    mockPartRows = [
      {
        id: "p-start",
        message_id: "m1",
        session_id: "s1",
        time_created: 1000,
        time_updated: 1000,
        data: JSON.stringify({ type: "step-start" }),
      },
      {
        id: "p-finish",
        message_id: "m1",
        session_id: "s1",
        time_created: 1500,
        time_updated: 1500,
        data: JSON.stringify({ type: "step-finish" }),
      },
      {
        id: "p-tool",
        message_id: "m1",
        session_id: "s1",
        time_created: 2000,
        time_updated: 2000,
        data: JSON.stringify({
          type: "tool",
          tool: "read_file",
          callID: "call-late",
          state: { status: "completed" },
        }),
      },
    ];
    const res = getSteps(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{
      steps: { tool_calls: unknown[] }[];
    }>;
    expect(body).resolves.toMatchObject({
      steps: [
        {
          tool_calls: [],
        },
      ],
    });
  });

  test("no parts returns 200 with empty steps", () => {
    sessionExists = true;
    mockPartRows = [];
    const res = getSteps(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{ session_id: string; steps: unknown[] }>;
    expect(body).resolves.toEqual({ session_id: "s1", steps: [] });
  });
});
