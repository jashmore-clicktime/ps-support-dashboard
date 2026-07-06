import { config } from "../config.js";

let cachedToken: { value: string; expiresAt: number } | null = null;

interface AuthMeta {
  domain: string;
  clientId: string;
}

async function fetchAuthMeta(): Promise<AuthMeta> {
  const res = await fetch(`${config.prismaticUrl}/auth/meta`);
  if (!res.ok) throw new Error(`Prismatic auth/meta failed (${res.status})`);
  return res.json() as Promise<AuthMeta>;
}

/** Exchange refresh token for a short-lived access token (cached). */
export async function getAccessToken(): Promise<string> {
  if (!config.prismaticRefreshToken) {
    throw new Error("PRISMATIC_REFRESH_TOKEN is not set");
  }
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) {
    return cachedToken.value;
  }

  const meta = await fetchAuthMeta();
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: meta.clientId,
    refresh_token: config.prismaticRefreshToken,
  });

  const res = await fetch(`https://${meta.domain}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Prismatic token exchange failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    expires_in?: number;
  };
  const ttlSec = data.expires_in ?? 3600;
  cachedToken = {
    value: data.access_token,
    expiresAt: now + ttlSec * 1000,
  };
  return data.access_token;
}
