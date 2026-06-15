import { test, describe, expect, mock, beforeEach } from "bun:test";

let sessionExists = true;
let mockMessageRows: unknown[] = [];
let mockPartRows: unknown[] = [];

function resetState() {
  sessionExists = true;
  mockMessageRows = [];
  mockPartRows = [];
}

mock.module("../src/db", () => ({
  getDb: () => {
    const queryFn = mock((sql: string) => {
      return {
        all: mock(() => {
          if (sql.includes("FROM message")) return mockMessageRows;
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

import { getMessages } from "../src/api/messages";

function makeReq(): Request {
  return new Request("http://localhost/api/sessions/s1/messages");
}

describe("getMessages", () => {
  beforeEach(() => {
    resetState();
  });

  test("session not found returns 404", () => {
    sessionExists = false;
    const res = getMessages(makeReq(), { id: "s-nope" }) as Response;
    expect(res.status).toBe(404);
    expect(res.json()).resolves.toEqual({ error: "session not found" });
  });

  test("session exists but no messages returns 200 with empty messages", () => {
    sessionExists = true;
    mockMessageRows = [];
    mockPartRows = [];
    const res = getMessages(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{ session_id: string; messages: unknown[] }>;
    expect(body).resolves.toEqual({ session_id: "s1", messages: [] });
  });

  test("malformed message data JSON does not crash, role is null", () => {
    sessionExists = true;
    mockMessageRows = [
      {
        id: "m1",
        session_id: "s1",
        time_created: 1000,
        time_updated: 1000,
        data: "{broken",
      },
    ];
    mockPartRows = [];
    const res = getMessages(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{ messages: { role: unknown }[] }>;
    expect(body).resolves.toHaveProperty("messages.0.role", null);
  });

  test("malformed part data JSON does not crash, type is invalid", () => {
    sessionExists = true;
    mockMessageRows = [
      {
        id: "m1",
        session_id: "s1",
        time_created: 1000,
        time_updated: 1000,
        data: JSON.stringify({ role: "user" }),
      },
    ];
    mockPartRows = [
      {
        id: "p1",
        message_id: "m1",
        session_id: "s1",
        time_created: 1000,
        time_updated: 1000,
        data: "{broken-part-json",
      },
    ];
    const res = getMessages(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{ messages: { parts: { type: string }[] }[] }>;
    expect(body).resolves.toHaveProperty("messages.0.parts.0.type", "invalid");
  });

  test("assistant message parses tokens and cost", () => {
    sessionExists = true;
    mockMessageRows = [
      {
        id: "m-assist",
        session_id: "s1",
        time_created: 1000,
        time_updated: 2000,
        data: JSON.stringify({
          role: "assistant",
          cost: 0.05,
          tokens: {
            input: 100,
            output: 200,
            reasoning: 50,
            cache: { read: 10, write: 5 },
            total: 350,
          },
          finish: "stop",
          providerID: "openai",
          modelID: "gpt-4",
        }),
      },
    ];
    mockPartRows = [];
    const res = getMessages(makeReq(), { id: "s1" }) as Response;
    expect(res.status).toBe(200);
    const body = res.json() as Promise<{
      messages: {
        role: string;
        cost: number;
        tokens: { input: number; output: number; reasoning: number; cache: { read: number; write: number }; total: number };
        finish: string;
        model: { providerID: string; modelID: string };
      }[];
    }>;
    expect(body).resolves.toMatchObject({
      messages: [
        {
          role: "assistant",
          cost: 0.05,
          tokens: {
            input: 100,
            output: 200,
            reasoning: 50,
            cache: { read: 10, write: 5 },
            total: 350,
          },
          finish: "stop",
          model: { providerID: "openai", modelID: "gpt-4" },
        },
      ],
    });
  });
});
