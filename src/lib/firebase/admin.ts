/**
 * Firebase Admin, server-only. Never import this from a "use client" module
 * - it authenticates as the service account with full admin privileges,
 * unlike src/lib/firebase/client.ts. Only Route Handlers (src/app/api/**)
 * and server libs use it.
 *
 * Implemented over Google's REST APIs (see ./firestore-rest.ts and
 * ./service-account.ts) instead of the firebase-admin package, which needs
 * gRPC and is far too large for Cloudflare Workers' free plan. The exported
 * API mirrors the firebase-admin calls this app makes, so call sites read
 * the same. Credentials are read lazily on first use, so routes that don't
 * need them don't crash before the env vars are configured.
 */
import "server-only";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { createFirestore, type Firestore } from "./firestore-rest";
import { getServiceAccount, getServiceAccountToken } from "./service-account";

export type { Firestore } from "./firestore-rest";

/** The ID token claims routes read; matches firebase-admin's DecodedIdToken. */
export type DecodedIdToken = {
  uid: string;
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  auth_time: number;
  iat: number;
  exp: number;
  [claim: string]: unknown;
};

type ActionCodeSettings = { url: string };

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

/** Same checks as firebase-admin's verifyIdToken (signature, iss, aud,
 * exp, non-empty sub, auth_time not in the future). */
async function verifyIdToken(idToken: string): Promise<DecodedIdToken> {
  const { projectId } = getServiceAccount();
  const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
    algorithms: ["RS256"],
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
  });
  const authTime = payload.auth_time;
  if (!payload.sub || typeof authTime !== "number" || authTime * 1000 > Date.now() + 5 * 60_000) {
    throw new Error("Invalid Firebase ID token");
  }
  return { ...payload, uid: payload.sub } as DecodedIdToken;
}

/** Errors carry firebase-admin's `code` strings (e.g. auth/user-not-found)
 * so existing catch blocks keep working. */
class AuthError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

async function generateOobLink(
  requestType: "PASSWORD_RESET" | "VERIFY_EMAIL",
  email: string,
  settings: ActionCodeSettings
): Promise<string> {
  const { projectId } = getServiceAccount();
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:sendOobCode`, {
    method: "POST",
    headers: { authorization: `Bearer ${await getServiceAccountToken()}`, "content-type": "application/json" },
    body: JSON.stringify({ requestType, email, returnOobLink: true, continueUrl: settings.url }),
  });
  const body = (await res.json().catch(() => ({}))) as { oobLink?: string; error?: { message?: string } };
  if (!res.ok || !body.oobLink) {
    const message = body.error?.message ?? String(res.status);
    const code = message.startsWith("EMAIL_NOT_FOUND") ? "auth/user-not-found" : "auth/internal-error";
    throw new AuthError(`Failed to generate ${requestType} link: ${message}`, code);
  }
  return body.oobLink;
}

const adminAuth = {
  verifyIdToken,
  generatePasswordResetLink: (email: string, settings: ActionCodeSettings) =>
    generateOobLink("PASSWORD_RESET", email, settings),
  generateEmailVerificationLink: (email: string, settings: ActionCodeSettings) =>
    generateOobLink("VERIFY_EMAIL", email, settings),
};

export function getAdminAuth() {
  return adminAuth;
}

export function getAdminFirestore(): Firestore {
  return createFirestore();
}
