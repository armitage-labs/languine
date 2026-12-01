import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

const ORIGINAL_ENV = { ...process.env };

mock.module("server-only", () => ({}));

describe("lib/auth", () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  test("isValidApiKey returns false when LANGUINE_API_KEY is not set", async () => {
    delete process.env.LANGUINE_API_KEY;
    const { isValidApiKey } = await import("../auth");
    expect(isValidApiKey("anything")).toBe(false);
    expect(isValidApiKey(null)).toBe(false);
    expect(isValidApiKey(undefined)).toBe(false);
  });

  test("isValidApiKey is timing-safe and returns true for the right key", async () => {
    process.env.LANGUINE_API_KEY = "deadbeef-".repeat(8);
    const { isValidApiKey } = await import("../auth");
    expect(isValidApiKey(process.env.LANGUINE_API_KEY!)).toBe(true);
  });

  test("isValidApiKey returns false for wrong/empty values", async () => {
    process.env.LANGUINE_API_KEY = "real-key";
    const { isValidApiKey } = await import("../auth");
    expect(isValidApiKey("wrong-key")).toBe(false);
    expect(isValidApiKey("")).toBe(false);
    expect(isValidApiKey(null)).toBe(false);
    expect(isValidApiKey(undefined)).toBe(false);
  });

  test("readApiKeyFromHeaders reads x-api-key", async () => {
    const { readApiKeyFromHeaders } = await import("../auth");
    const headers = new Headers({ "x-api-key": "abc" });
    expect(readApiKeyFromHeaders(headers)).toBe("abc");
  });

  test("requireApiKey throws on missing/invalid key", async () => {
    process.env.LANGUINE_API_KEY = "real-key";
    const { requireApiKey, ApiKeyError } = await import("../auth");

    expect(() => requireApiKey(new Headers())).toThrow(ApiKeyError);
    expect(() =>
      requireApiKey(new Headers({ "x-api-key": "wrong" })),
    ).toThrow(ApiKeyError);
    expect(() =>
      requireApiKey(new Headers({ "x-api-key": "real-key" })),
    ).not.toThrow();
  });

  test("isOwnerRequest is permissive in development", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    const { isOwnerRequest } = await import("../auth");
    expect(isOwnerRequest()).toBe(true);
  });

  test("isOwnerRequest is never granted on a deployed build", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    const { isOwnerRequest } = await import("../auth");

    for (const vercelEnv of [undefined, "production", "preview"]) {
      if (vercelEnv) process.env.VERCEL_ENV = vercelEnv;
      else delete process.env.VERCEL_ENV;
      expect(isOwnerRequest()).toBe(false);
    }
  });
});

describe("trpc context on a deployed build", () => {
  const PROTECTION_HEADERS = ["x-vercel-protection-bypass", "x-vercel-id-token"];

  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.LANGUINE_API_KEY = "real-key";
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  for (const vercelEnv of [undefined, "production", "preview"]) {
    const label = vercelEnv ?? "unset";

    test(`a Vercel protection header alone is not a caller (VERCEL_ENV ${label})`, async () => {
      if (vercelEnv) process.env.VERCEL_ENV = vercelEnv;
      else delete process.env.VERCEL_ENV;
      const { createTRPCContext } = await import("../../trpc/init");

      expect((await createTRPCContext({ headers: new Headers() })).caller).toBe(
        null,
      );
      for (const name of PROTECTION_HEADERS) {
        const ctx = await createTRPCContext({
          headers: new Headers({ [name]: "x" }),
        });
        expect(ctx.caller).toBe(null);
      }
    });

    test(`the API key is still a caller (VERCEL_ENV ${label})`, async () => {
      if (vercelEnv) process.env.VERCEL_ENV = vercelEnv;
      else delete process.env.VERCEL_ENV;
      const { createTRPCContext } = await import("../../trpc/init");

      const ok = await createTRPCContext({
        headers: new Headers({ "x-api-key": "real-key" }),
      });
      expect(ok.caller).toBe("api-key");

      const wrong = await createTRPCContext({
        headers: new Headers({
          "x-api-key": "wrong-key",
          "x-vercel-protection-bypass": "x",
        }),
      });
      expect(wrong.caller).toBe(null);
    });
  }
});
