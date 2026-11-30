/**
 * Server-side half of src/lib/cloudinary.ts - the only place the Cloudinary
 * API secret is used. Every asset lives under
 * `founderos/{workspaceId}/{kind}/...`, so the folder itself says which
 * workspace an asset belongs to and which Firestore collection's write
 * rule governs it. Both signing an upload and deleting an asset check the
 * caller's role against that same mapping, so a member can only touch
 * assets they could already create/delete the owning record for.
 */
import "server-only";
import { createHash } from "node:crypto";
import { CONTRIBUTOR_ROLES, FINANCE_ROLES, MANAGER_ROLES } from "@/lib/auth/server";
import type { Role } from "@/lib/types";

/** Cloudinary's request signature: SHA-1 of the alphabetically sorted
 * `key=value` pairs joined by `&`, followed by the API secret. Same as the
 * SDK's utils.api_sign_request, without pulling the SDK into the Worker. */
export function signCloudinaryParams(params: Record<string, string | number>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

/** Deletes an asset via the Upload API's destroy endpoint. Throws on an
 * HTTP error; a missing asset resolves (result "not found"), as the SDK did. */
export async function destroyCloudinaryAsset(publicId: string, resourceType: string): Promise<void> {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) throw new Error("Cloudinary isn't configured");

  const timestamp = Math.round(Date.now() / 1000);
  const signature = signCloudinaryParams({ public_id: publicId, timestamp }, apiSecret);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/destroy`, {
    method: "POST",
    body: new URLSearchParams({ public_id: publicId, timestamp: String(timestamp), api_key: apiKey, signature }),
  });
  if (!res.ok) throw new Error(`Cloudinary destroy failed: ${res.status}`);
}

/** Mirrors firestore.rules: documents -> canContribute, receipts and
 * investment documents -> canManageFinance, company logos -> canManage. */
/** Co-founders (company-scoped) get all of these too: they upload documents,
 * receipts and logos for their own companies. Asset folders aren't
 * per-company, so this check is by role; the Firestore record the asset is
 * attached to is what's company-scoped. */
const FOLDER_ROLES: Record<string, readonly Role[]> = {
  documents: [...CONTRIBUTOR_ROLES, "cofounder"],
  receipts: [...FINANCE_ROLES, "cofounder"],
  "investment-documents": [...FINANCE_ROLES, "cofounder"],
  logos: [...MANAGER_ROLES, "cofounder"],
};

/** Parses `founderos/{workspaceId}/{kind}` (a folder) or
 * `founderos/{workspaceId}/{kind}/...` (a public id). Returns null for
 * anything outside that shape or for an unknown kind. */
export function parseAssetPath(path: string): { workspaceId: string; allowedRoles: readonly Role[] } | null {
  const [root, workspaceId, kind] = path.split("/");
  if (root !== "founderos" || !workspaceId || !kind) return null;
  const allowedRoles = FOLDER_ROLES[kind];
  return allowedRoles ? { workspaceId, allowedRoles } : null;
}
