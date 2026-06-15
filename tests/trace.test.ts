import { test, describe, expect } from "bun:test";
import { getTraceDetail } from "../src/api/trace";

describe("getTraceDetail path validation", () => {
  test("empty filename returns 400", () => {
    const req = new Request("http://localhost/api/trace/logs/");
    const res = getTraceDetail(req, { filename: "" }) as Response;
    expect(res.status).toBe(400);
    expect(res.json()).resolves.toEqual({ error: "Invalid filename" });
  });

  test("path traversal with .. returns 400", () => {
    const req = new Request("http://localhost/api/trace/logs/../../etc/passwd");
    const res = getTraceDetail(req, { filename: "../../etc/passwd" }) as Response;
    expect(res.status).toBe(400);
  });

  test("absolute path returns 400", () => {
    const req = new Request("http://localhost/api/trace/logs//etc/passwd");
    const res = getTraceDetail(req, { filename: "/etc/passwd" }) as Response;
    expect(res.status).toBe(400);
  });

  test("Windows backslash traversal returns 400", () => {
    const req = new Request("http://localhost/api/trace/logs/");
    const res = getTraceDetail(req, { filename: "..\\..\\windows\\system32" }) as Response;
    expect(res.status).toBe(400);
  });

  test("normal filename passes path validation (404 or 200, not 400)", () => {
    const req = new Request("http://localhost/api/trace/logs/test.jsonl");
    const res = getTraceDetail(req, { filename: "test.jsonl" }) as Response;
    expect(res.status).not.toBe(400);
  });
});
