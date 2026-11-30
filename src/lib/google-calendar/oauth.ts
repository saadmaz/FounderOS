import "server-only";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { GOOGLE_TOKEN_URL, oauthConfig } from "./client";

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

/**
 * `calendar.events` grants read/write on events across the connected
 * account's calendars (needed for "primary" - see src/lib/google-calendar/
 * sync.ts), not just calendars/events this app itself created. That's a
 * deliberate, explicit choice: every event on the connected primary
 * calendar becomes visible to the whole FounderOS workspace, not just
 * FounderOS-originated ones.
 *
 * `tasks` grants read/write on Google Tasks (see ./task-sync.ts) - the
 * "Tasks" panel inside Google Calendar, a separate API from Calendar
 * events. This is push-only (FounderOS -> Google), so read access isn't
 * strictly needed, but Google doesn't offer a write-only Tasks scope.
 *
 * Anyone who connected before either of these scopes was added needs to
 * disconnect and reconnect to grant them - Google won't silently upgrade
 * an existing grant.
 */
export const GOOGLE_CALENDAR_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/tasks",
];

/** httpOnly cookie carrying the `oauthStates` id from the connect route to
 * the callback route, binding the OAuth flow to the browser that started it. */
export const OAUTH_STATE_COOKIE = "gcal_oauth_state";

export function buildConsentUrl(state: string): string {
  const { clientId, redirectUri } = oauthConfig();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    access_type: "offline",
    // Forces Google to hand back a refresh_token even if this account
    // already granted these scopes once before (otherwise a reconnect
    // after a revoke would silently omit it).
    prompt: "consent",
    scope: GOOGLE_CALENDAR_SCOPES.join(" "),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export async function exchangeCodeForTokens(code: string) {
  const { clientId, clientSecret, redirectUri } = oauthConfig();
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
    }),
  });
  const tokens = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
    scope?: string;
    error_description?: string;
  };
  if (!res.ok) {
    throw new Error(`Google token exchange failed: ${tokens.error_description ?? res.status}`);
  }
  if (!tokens.access_token || !tokens.refresh_token || !tokens.id_token) {
    throw new Error("Google didn't return the expected tokens - reconnect to grant access again.");
  }

  // The `openid` scope gets us an id_token (a signed JWT) alongside the
  // access/refresh tokens - verifying it locally gets the account email
  // without a second network call to a separate userinfo API.
  const { payload } = await jwtVerify(tokens.id_token, GOOGLE_JWKS, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: clientId,
  });
  const email = typeof payload.email === "string" ? payload.email : undefined;
  if (!email) {
    throw new Error("Google didn't return an account email.");
  }

  return {
    email,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiryDate: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    scope: tokens.scope ?? GOOGLE_CALENDAR_SCOPES.join(" "),
  };
}

export async function revokeConnectionTokens(refreshToken: string): Promise<void> {
  try {
    const res = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshToken }),
    });
    if (!res.ok) throw new Error(`Revoke returned ${res.status}`);
  } catch (err) {
    // Already-revoked/expired tokens throw here - fine, we're disconnecting
    // anyway, so there's nothing left worth doing about it.
    console.error("Google token revoke failed (continuing with local disconnect):", err);
  }
}
