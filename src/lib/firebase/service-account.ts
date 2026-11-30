/**
 * Google service-account auth over plain fetch + WebCrypto (via jose), so
 * the server bundle doesn't need firebase-admin / google-auth-library -
 * those pull in gRPC and protobuf, which blow past Cloudflare Workers'
 * free-plan bundle size limit and can't run on Workers anyway.
 */
import "server-only";
import { importPKCS8, SignJWT } from "jose";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/cloud-platform";

export type ServiceAccount = { projectId: string; clientEmail: string; privateKey: string };

export function getServiceAccount(): ServiceAccount {
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Firebase Admin isn't configured - set FIREBASE_ADMIN_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL, " +
        "and FIREBASE_ADMIN_PRIVATE_KEY (from Firebase Console > Project Settings > Service Accounts > " +
        "Generate new private key)."
    );
  }
  return { projectId, clientEmail, privateKey };
}

// Cached per Worker isolate; refreshed a minute before Google's 1h expiry.
let cached: { token: string; expiresAt: number } | undefined;
let inflight: Promise<string> | undefined;

async function fetchAccessToken(): Promise<string> {
  const { clientEmail, privateKey } = getServiceAccount();
  const key = await importPKCS8(privateKey, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(clientEmail)
    .setAudience(TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(`Service account token exchange failed: ${body.error_description ?? res.status}`);
  }
  cached = { token: body.access_token, expiresAt: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000 };
  return body.access_token;
}

export async function getServiceAccountToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  inflight ??= fetchAccessToken().finally(() => {
    inflight = undefined;
  });
  return inflight;
}
