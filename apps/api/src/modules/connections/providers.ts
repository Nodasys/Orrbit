import type { LinkedAccountProvider } from "@orrbit/shared";
import { env, publicBaseUrl } from "../../config/env.js";

/** What Orrbit keeps about an account on another service. */
export interface ExternalIdentity {
  externalId: string;
  username: string;
  displayName: string | null;
  profileUrl: string | null;
}

export class LinkError extends Error {
  constructor(
    readonly reason: "cancelled" | "invalid" | "unavailable" | "upstream",
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 10_000;
const STEAM_OPENID = "https://steamcommunity.com/openid/login";
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const OPENID_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
const STEAM_ID_PATTERN = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;

export function callbackUrl(provider: LinkedAccountProvider): string {
  return `${publicBaseUrl}/api/connections/${provider}/callback`;
}

export function isProviderAvailable(provider: LinkedAccountProvider): boolean {
  switch (provider) {
    case "discord":
      return Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET);
    case "github":
      return Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
    case "steam":
      return env.STEAM_LINKING_ENABLED;
  }
}

export function authorizeUrl(provider: LinkedAccountProvider, state: string): string {
  const redirect = callbackUrl(provider);
  switch (provider) {
    case "discord": {
      const url = new URL("https://discord.com/oauth2/authorize");
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: env.DISCORD_CLIENT_ID ?? "",
        // Only the public identity: no e-mail, servers or messages.
        scope: "identify",
        redirect_uri: redirect,
        state,
        prompt: "consent",
      }).toString();
      return url.toString();
    }
    case "github": {
      const url = new URL("https://github.com/login/oauth/authorize");
      // No scope: read-only access to public profile information.
      url.search = new URLSearchParams({
        client_id: env.GITHUB_CLIENT_ID ?? "",
        redirect_uri: redirect,
        state,
        allow_signup: "false",
      }).toString();
      return url.toString();
    }
    case "steam": {
      const returnTo = new URL(redirect);
      returnTo.searchParams.set("state", state);
      const url = new URL(STEAM_OPENID);
      url.search = new URLSearchParams({
        "openid.ns": OPENID_NS,
        "openid.mode": "checkid_setup",
        "openid.return_to": returnTo.toString(),
        "openid.realm": publicBaseUrl,
        "openid.identity": OPENID_SELECT,
        "openid.claimed_id": OPENID_SELECT,
      }).toString();
      return url.toString();
    }
  }
}

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, {
      redirect: "error",
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "Orrbit", ...(init.headers ?? {}) },
    });
  } catch {
    throw new LinkError("upstream", `Could not reach ${new URL(url).host}`);
  }
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new LinkError("upstream", `Upstream answered ${response.status}`);
  try {
    return (await response.json()) as T;
  } catch {
    throw new LinkError("upstream", "Upstream sent an unreadable answer");
  }
}

function clip(value: string | null | undefined, max: number): string | null {
  const text = value?.trim();
  return text ? text.slice(0, max) : null;
}

function requireCode(query: Record<string, string | undefined>): string {
  if (query.error) throw new LinkError("cancelled", "Sign-in was cancelled");
  const code = query.code;
  if (!code || code.length > 512) throw new LinkError("invalid", "Missing authorization code");
  return code;
}

async function discordIdentity(query: Record<string, string | undefined>) {
  const code = requireCode(query);
  const clientId = env.DISCORD_CLIENT_ID ?? "";
  const clientSecret = env.DISCORD_CLIENT_SECRET ?? "";
  const token = await json<{ access_token?: string }>(
    await request("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: callbackUrl("discord"),
        client_id: clientId,
        client_secret: clientSecret,
      }),
    }),
  );
  if (!token.access_token) throw new LinkError("upstream", "Discord sent no token");
  try {
    const user = await json<{ id: string; username: string; global_name?: string | null }>(
      await request("https://discord.com/api/users/@me", {
        headers: { Authorization: `Bearer ${token.access_token}` },
      }),
    );
    if (!/^\d{1,30}$/.test(user.id)) throw new LinkError("upstream", "Unexpected Discord id");
    return {
      externalId: user.id,
      username: clip(user.username, 100) ?? user.id,
      displayName: clip(user.global_name, 100),
      profileUrl: `https://discord.com/users/${user.id}`,
    };
  } finally {
    // The identity is all Orrbit needs: give the token back straight away.
    void request("https://discord.com/api/oauth2/token/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        token: token.access_token,
        token_type_hint: "access_token",
        client_id: clientId,
        client_secret: clientSecret,
      }),
    }).catch(() => undefined);
  }
}

async function githubIdentity(query: Record<string, string | undefined>) {
  const code = requireCode(query);
  const clientId = env.GITHUB_CLIENT_ID ?? "";
  const clientSecret = env.GITHUB_CLIENT_SECRET ?? "";
  const token = await json<{ access_token?: string; error?: string }>(
    await request("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: callbackUrl("github"),
      }),
    }),
  );
  if (!token.access_token) throw new LinkError("invalid", token.error ?? "GitHub sent no token");
  try {
    const user = await json<{ id: number; login: string; name?: string | null; html_url?: string }>(
      await request("https://api.github.com/user", {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token.access_token}`,
        },
      }),
    );
    if (!Number.isSafeInteger(user.id)) throw new LinkError("upstream", "Unexpected GitHub id");
    return {
      externalId: String(user.id),
      username: clip(user.login, 100) ?? String(user.id),
      displayName: clip(user.name, 100),
      profileUrl: `https://github.com/${encodeURIComponent(user.login)}`,
    };
  } finally {
    void request(`https://api.github.com/applications/${encodeURIComponent(clientId)}/token`, {
      method: "DELETE",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ access_token: token.access_token }),
    }).catch(() => undefined);
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function steamPersonaFromApi(steamId: string, key: string): Promise<string | null> {
  const url = new URL("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/");
  url.search = new URLSearchParams({ key, steamids: steamId }).toString();
  const body = await json<{ response?: { players?: Array<{ personaname?: string }> } }>(
    await request(url.toString()),
  );
  return clip(body.response?.players?.[0]?.personaname, 100);
}

async function steamPersonaFromProfile(steamId: string): Promise<string | null> {
  // Steam often answers 429 to servers for a moment: try again once before giving up.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await wait(attempt * 1500);
    // A custom profile address redirects within steamcommunity.com.
    const response = await request(`https://steamcommunity.com/profiles/${steamId}/?xml=1`, {
      redirect: "follow",
      headers: { Accept: "text/xml" },
    });
    if (response.status === 429 || response.status >= 500) continue;
    if (!response.ok) return null;
    const xml = (await response.text()).slice(0, 20_000);
    const match = /<steamID><!\[CDATA\[([^\]]{1,100})\]\]><\/steamID>/.exec(xml);
    return clip(match?.[1], 100);
  }
  return null;
}

/** The public Steam name, or null when Steam would not say right now. */
export async function steamPersona(steamId: string): Promise<string | null> {
  if (env.STEAM_WEB_API_KEY) {
    try {
      const name = await steamPersonaFromApi(steamId, env.STEAM_WEB_API_KEY);
      if (name) return name;
    } catch {
      /* fall back to the public profile */
    }
  }
  try {
    return await steamPersonaFromProfile(steamId);
  } catch {
    return null;
  }
}

async function steamIdentity(query: Record<string, string | undefined>, state: string) {
  if (query["openid.mode"] === "cancel") throw new LinkError("cancelled", "Sign-in was cancelled");
  if (query["openid.mode"] !== "id_res" || query["openid.op_endpoint"] !== STEAM_OPENID) {
    throw new LinkError("invalid", "Not a Steam sign-in answer");
  }
  // The answer must come back to this exact page, for this exact attempt.
  const returnTo = query["openid.return_to"] ?? "";
  const expected = new URL(callbackUrl("steam"));
  expected.searchParams.set("state", state);
  if (returnTo !== expected.toString()) throw new LinkError("invalid", "Unexpected return address");
  const claimed = STEAM_ID_PATTERN.exec(query["openid.claimed_id"] ?? "");
  if (!claimed || query["openid.identity"] !== query["openid.claimed_id"]) {
    throw new LinkError("invalid", "Unexpected Steam identity");
  }

  // Ask Steam itself whether it really signed this answer.
  const check = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith("openid.") && typeof value === "string") check.set(key, value);
  }
  check.set("openid.mode", "check_authentication");
  const response = await request(STEAM_OPENID, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: check,
  });
  const verdict = response.ok ? await response.text() : "";
  if (!/^is_valid\s*:\s*true$/m.test(verdict)) {
    throw new LinkError("invalid", "Steam did not confirm the sign-in");
  }

  const steamId = claimed[1]!;
  const persona = await steamPersona(steamId);
  return {
    externalId: steamId,
    username: persona ?? steamId,
    displayName: null,
    profileUrl: `https://steamcommunity.com/profiles/${steamId}`,
  };
}

export async function resolveIdentity(
  provider: LinkedAccountProvider,
  query: Record<string, string | undefined>,
  state: string,
): Promise<ExternalIdentity> {
  if (!isProviderAvailable(provider)) {
    throw new LinkError("unavailable", "This service is not set up on this server");
  }
  switch (provider) {
    case "discord":
      return discordIdentity(query);
    case "github":
      return githubIdentity(query);
    case "steam":
      return steamIdentity(query, state);
  }
}
