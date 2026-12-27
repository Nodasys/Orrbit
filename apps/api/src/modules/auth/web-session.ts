import { env } from "../../config/env.js";
import { parseDurationMs } from "../../lib/tokens.js";

/**
 * Browser sessions (the web client). The refresh token never reaches page
 * scripts: it lives in an HttpOnly, SameSite=Strict cookie scoped to the auth
 * routes. Only requests that carry the `x-orrbit-client: web` header use it: a
 * custom header cannot be sent cross-site without a CORS preflight, so another
 * site cannot make the browser refresh or end a session (no CSRF).
 */
export const WEB_CLIENT_HEADER = "x-orrbit-client";
export const REFRESH_COOKIE = "orrbit_refresh";
const COOKIE_PATH = "/api/auth";
const TOKEN = /^[A-Za-z0-9_-]{16,256}$/;

type Headers = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function isWebClient(headers: Headers): boolean {
  return first(headers[WEB_CLIENT_HEADER]) === "web";
}

export function readRefreshCookie(headers: Headers): string | null {
  const cookie = first(headers.cookie);
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== REFRESH_COOKIE) continue;
    const value = rest.join("=");
    return TOKEN.test(value) ? value : null;
  }
  return null;
}

function cookie(value: string, maxAgeSeconds: number, secure: boolean): string {
  return [
    `${REFRESH_COOKIE}=${value}`,
    `Path=${COOKIE_PATH}`,
    `Max-Age=${maxAgeSeconds}`,
    "HttpOnly",
    "SameSite=Strict",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function refreshCookie(token: string, secure: boolean): string {
  return cookie(token, Math.floor(parseDurationMs(env.JWT_REFRESH_TTL) / 1000), secure);
}

export function clearedRefreshCookie(secure: boolean): string {
  return cookie("", 0, secure);
}

/** The refresh token a web request means: its cookie, unless the body names one. */
export function webRefreshBody(headers: Headers, body: unknown): unknown {
  if (!isWebClient(headers)) return body;
  const given =
    body && typeof body === "object" && "refreshToken" in body
      ? (body as { refreshToken?: unknown }).refreshToken
      : undefined;
  if (typeof given === "string" && given) return body;
  return { refreshToken: readRefreshCookie(headers) ?? "" };
}

/**
 * For web clients: moves the refresh token from the answer into the cookie.
 * Other clients get the answer unchanged.
 */
export function moveRefreshTokenToCookie<T extends { tokens?: { refreshToken: string } }>(
  headers: Headers,
  secure: boolean,
  result: T,
  setCookie: (value: string) => void,
): T | (Omit<T, "tokens"> & { tokens: Omit<NonNullable<T["tokens"]>, "refreshToken"> }) {
  if (!isWebClient(headers) || !result.tokens) return result;
  const { refreshToken, ...tokens } = result.tokens;
  setCookie(refreshCookie(refreshToken, secure));
  return { ...result, tokens };
}
