import "server-only";
import { timingSafeEqual } from "node:crypto";

const HEADER_NAME = "x-api-key";

let warnedMissingKey = false;

function getExpectedKey(): string | null {
  const key = process.env.LANGUINE_API_KEY;
  if (!key) {
    if (!warnedMissingKey) {
      warnedMissingKey = true;
      console.warn(
        "[languine] LANGUINE_API_KEY is not set. All API requests will be rejected. Generate one (e.g. `openssl rand -hex 32`) and set it on your Vercel project.",
      );
    }
    return null;
  }
  return key;
}

export function isValidApiKey(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const expected = getExpectedKey();
  if (!expected) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function readApiKeyFromHeaders(headers: Headers): string | null {
  return headers.get(HEADER_NAME);
}

/**
 * The owner path exists for local development only: with `next dev` there is
 * no API key at hand, so tRPC calls to a server running on your own machine
 * are let through.
 *
 * A deployed build never grants it. A request header can't prove who is
 * calling: its presence says nothing about its value, and Vercel only checks
 * its own protection headers on deployments that have Deployment Protection
 * switched on. Every caller of a deployed build (the CLI and the GitHub
 * Action) authenticates with `LANGUINE_API_KEY`.
 */
export function isOwnerRequest(): boolean {
  return process.env.NODE_ENV !== "production";
}

export function requireApiKey(headers: Headers): void {
  const candidate = readApiKeyFromHeaders(headers);
  if (!isValidApiKey(candidate)) {
    throw new ApiKeyError();
  }
}

export class ApiKeyError extends Error {
  readonly status = 401;
  constructor() {
    super("Invalid or missing API key");
  }
}
