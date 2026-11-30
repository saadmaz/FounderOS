/**
 * Server-only Google API client plumbing for the Calendar sync integration.
 * Never import this from a "use client" module - see
 * src/lib/firebase/admin.ts for why (same reasoning, same rule).
 */
import "server-only";
// Plain fetch against the Calendar/Tasks REST APIs - the googleapis SDKs
// (gaxios, google-auth-library) are too large for Cloudflare Workers' free
// plan. Their packages stay as devDependencies for the type definitions
// only; type imports are erased from the bundle.
import type { calendar_v3 } from "@googleapis/calendar";
import type { tasks_v1 } from "@googleapis/tasks";
import { getAdminFirestore } from "@/lib/firebase/admin";
import type { GoogleCalendarConnection } from "@/lib/types";

function envOrThrow(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} isn't configured - Google Calendar sync needs GOOGLE_OAUTH_CLIENT_ID, ` +
        "GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI (see .env)."
    );
  }
  return value;
}

/** Cheap enough to check before offering the "Connect" button - lets the
 * rest of the app run fine with the integration simply inactive. */
export function isGoogleCalendarConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID &&
      process.env.GOOGLE_OAUTH_CLIENT_SECRET &&
      process.env.GOOGLE_OAUTH_REDIRECT_URI
  );
}

export function oauthConfig() {
  return {
    clientId: envOrThrow("GOOGLE_OAUTH_CLIENT_ID"),
    clientSecret: envOrThrow("GOOGLE_OAUTH_CLIENT_SECRET"),
    redirectUri: envOrThrow("GOOGLE_OAUTH_REDIRECT_URI"),
  };
}

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

/** Shaped like googleapis' GaxiosError for the fields callers read:
 * `code` is the HTTP status, `errors` is Google's error detail list. */
export class GoogleApiError extends Error {
  constructor(message: string, readonly code: number, readonly errors?: Array<{ reason?: string }>) {
    super(message);
  }
}

type Params = Record<string, unknown> & { requestBody?: unknown };
type ApiResponse<T> = Promise<{ data: T }>;

/**
 * Access-token holder for one connection: refreshes ~5 minutes before
 * expiry (or after a 401) and persists the refreshed token to Firestore so
 * the next request doesn't refresh again. Shared by the Calendar and Tasks
 * clients so a refresh from either is reused by both.
 */
function tokenSourceFor(connection: GoogleCalendarConnection) {
  let accessToken = connection.accessToken;
  let expiryDate = connection.expiryDate ?? 0;
  let refreshing: Promise<string> | undefined;

  async function refresh(): Promise<string> {
    const { clientId, clientSecret } = oauthConfig();
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: connection.refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !body.access_token) {
      throw new GoogleApiError(`Google token refresh failed: ${body.error_description ?? body.error ?? res.status}`, res.status);
    }
    accessToken = body.access_token;
    expiryDate = Date.now() + (body.expires_in ?? 3600) * 1000;
    const patch: Record<string, unknown> = { accessToken, expiryDate };
    if (body.refresh_token) patch.refreshToken = body.refresh_token;
    await getAdminFirestore()
      .doc(`googleCalendarConnections/${connection.uid}`)
      .update(patch)
      .catch((err) => console.error("Failed to persist refreshed Google tokens:", err));
    return accessToken;
  }

  return {
    async get(force = false): Promise<string> {
      if (!force && accessToken && expiryDate - 5 * 60_000 > Date.now()) return accessToken;
      refreshing ??= refresh().finally(() => {
        refreshing = undefined;
      });
      return refreshing;
    },
  };
}

type TokenSource = ReturnType<typeof tokenSourceFor>;

/** Fills `{name}` placeholders in `path` from params; whatever's left (other
 * than requestBody) becomes the query string, arrays as repeated keys. */
async function callGoogle<T>(tokens: TokenSource, method: string, path: string, params: Params = {}): ApiResponse<T> {
  const { requestBody, ...rest } = params;
  const url = new URL(
    path.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = rest[name];
      delete rest[name];
      return encodeURIComponent(String(value));
    })
  );
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined || value === null) continue;
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, String(v));
  }

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${await tokens.get(attempt > 0)}`,
        ...(requestBody !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: requestBody !== undefined ? JSON.stringify(requestBody) : undefined,
    });
    if (res.status === 401 && attempt === 0) continue;
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const error = (json as { error?: { message?: string; errors?: Array<{ reason?: string }> } }).error;
      throw new GoogleApiError(error?.message ?? `Google API ${res.status}`, res.status, error?.errors);
    }
    return { data: json as T };
  }
}

const CAL = "https://www.googleapis.com/calendar/v3";
const TASKS = "https://tasks.googleapis.com/tasks/v1";

function calendarApi(tokens: TokenSource) {
  return {
    events: {
      list: (p: Params) => callGoogle<calendar_v3.Schema$Events>(tokens, "GET", `${CAL}/calendars/{calendarId}/events`, p),
      insert: (p: Params) => callGoogle<calendar_v3.Schema$Event>(tokens, "POST", `${CAL}/calendars/{calendarId}/events`, p),
      patch: (p: Params) =>
        callGoogle<calendar_v3.Schema$Event>(tokens, "PATCH", `${CAL}/calendars/{calendarId}/events/{eventId}`, p),
      delete: (p: Params) => callGoogle<void>(tokens, "DELETE", `${CAL}/calendars/{calendarId}/events/{eventId}`, p),
      watch: (p: Params) =>
        callGoogle<calendar_v3.Schema$Channel>(tokens, "POST", `${CAL}/calendars/{calendarId}/events/watch`, p),
    },
    channels: {
      stop: (p: Params) => callGoogle<void>(tokens, "POST", `${CAL}/channels/stop`, p),
    },
  };
}

function tasksApi(tokens: TokenSource) {
  return {
    tasklists: {
      get: (p: Params) => callGoogle<tasks_v1.Schema$TaskList>(tokens, "GET", `${TASKS}/users/@me/lists/{tasklist}`, p),
      insert: (p: Params) => callGoogle<tasks_v1.Schema$TaskList>(tokens, "POST", `${TASKS}/users/@me/lists`, p),
    },
    tasks: {
      list: (p: Params) => callGoogle<tasks_v1.Schema$Tasks>(tokens, "GET", `${TASKS}/lists/{tasklist}/tasks`, p),
      insert: (p: Params) => callGoogle<tasks_v1.Schema$Task>(tokens, "POST", `${TASKS}/lists/{tasklist}/tasks`, p),
      patch: (p: Params) => callGoogle<tasks_v1.Schema$Task>(tokens, "PATCH", `${TASKS}/lists/{tasklist}/tasks/{task}`, p),
      delete: (p: Params) => callGoogle<void>(tokens, "DELETE", `${TASKS}/lists/{tasklist}/tasks/{task}`, p),
    },
  };
}

export type CalendarClient = ReturnType<typeof calendarApi>;
export type TasksClient = ReturnType<typeof tasksApi>;

// One token source per connection object, so a Calendar call and a Tasks
// call in the same run share one refresh.
const tokenSources = new WeakMap<GoogleCalendarConnection, TokenSource>();
function tokensFor(connection: GoogleCalendarConnection): TokenSource {
  let source = tokenSources.get(connection);
  if (!source) tokenSources.set(connection, (source = tokenSourceFor(connection)));
  return source;
}

export function calendarClientFor(connection: GoogleCalendarConnection): CalendarClient {
  return calendarApi(tokensFor(connection));
}

export function tasksClientFor(connection: GoogleCalendarConnection): TasksClient {
  return tasksApi(tokensFor(connection));
}

/** True for Google API responses that mean "you're going too fast," not
 * "this request is wrong" - `code` is a plain HTTP 429, or a 403 whose
 * body's `errors[].reason` names a rate/quota limit specifically (Calendar
 * and Tasks both use 403 for this, confusingly the same code used for a
 * real permission denial - the reason field is what actually distinguishes
 * them). See withGoogleRetry below for why this matters. */
function isRateLimited(err: unknown): boolean {
  const e = err as { code?: number; message?: string; errors?: Array<{ reason?: string }> };
  if (e?.code === 429) return true;
  const reason = e?.errors?.[0]?.reason;
  if (reason === "rateLimitExceeded" || reason === "userRateLimitExceeded" || reason === "quotaExceeded") {
    return true;
  }
  return e?.code === 403 && /quota|rate limit/i.test(e.message ?? "");
}

/**
 * Retries a single Google API call with exponential backoff (+ jitter) on a
 * rate-limit response, up to `attempts` times - anything else (a real
 * permission error, a 404, a network failure) rethrows immediately on the
 * first try. Every write in sync.ts and task-sync.ts goes through this:
 * without it, a workspace with enough calendar/task history to push in one
 * burst reliably hits Calendar's "queries per minute per user" quota, and
 * that one transient error was marking the *whole* connection as broken
 * (see markConnectionError) even though most items had already synced fine
 * and would keep succeeding on the very next request.
 */
export async function withGoogleRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= attempts - 1 || !isRateLimited(err)) throw err;
      const delayMs = 500 * 2 ** attempt + Math.random() * 300;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export async function getConnection(uid: string): Promise<GoogleCalendarConnection | null> {
  const snap = await getAdminFirestore().doc(`googleCalendarConnections/${uid}`).get();
  if (!snap.exists) return null;
  return snap.data() as GoogleCalendarConnection;
}

export async function markConnectionError(uid: string, err: unknown): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  await getAdminFirestore()
    .doc(`googleCalendarConnections/${uid}`)
    .update({ status: "error", lastError: message })
    .catch(() => {});
}

export async function markConnectionHealthy(uid: string): Promise<void> {
  await getAdminFirestore()
    .doc(`googleCalendarConnections/${uid}`)
    .update({ status: "connected", lastError: null, lastSyncedAt: Date.now() })
    .catch(() => {});
}

// Deliberately close to (not much longer than) the 60s maxDuration every
// caller of runFullSync runs under - if the platform kills an invocation
// for running too long, the lock's own `finally` never gets to run, so
// this TTL is what actually un-sticks it, not that cleanup code. 5 minutes
// here would mean a single killed run blocks every subsequent "Sync now"
// click (and the daily cron) for 5 minutes for no reason.
const SYNC_LOCK_MS = 90 * 1000;

/**
 * Prevents overlapping full-sync runs for the same connection. Repeated
 * "Sync now" clicks, or the reconcile cron landing while a manual sync is
 * still in flight, had nothing stopping them from running concurrently -
 * each one on its own stayed under Calendar's per-minute rate limit, but
 * stacked on top of each other they didn't. Returns false (and does
 * nothing) if a sync is already in progress; true if this call acquired
 * the lock and should proceed - see runFullSync in ./full-sync.ts, the
 * only caller. Not a Firestore transaction (just a read then a write), but
 * that's fine here: this guards against a frustrated user clicking a
 * button several times or two schedules overlapping, not a hostile actor
 * racing it on purpose.
 */
export async function acquireSyncLock(uid: string): Promise<boolean> {
  const ref = getAdminFirestore().doc(`googleCalendarConnections/${uid}`);
  const snap = await ref.get();
  const lockedUntil = (snap.data() as GoogleCalendarConnection | undefined)?.syncLockedUntil;
  if (lockedUntil && lockedUntil > Date.now()) return false;
  await ref.update({ syncLockedUntil: Date.now() + SYNC_LOCK_MS });
  return true;
}

export async function releaseSyncLock(uid: string): Promise<void> {
  await getAdminFirestore()
    .doc(`googleCalendarConnections/${uid}`)
    .update({ syncLockedUntil: null })
    .catch(() => {});
}
