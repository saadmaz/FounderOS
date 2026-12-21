import { NextResponse } from "next/server";
import { fileResponse, getFileBucket } from "@/lib/files/bucket";
import { isPublicKind, parseFileKey } from "@/lib/files/keys";

export const runtime = "nodejs";

/** Serves logos and avatars, and nothing else: a private file's key is
 * refused here even if someone knows it. */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.join("/");
  const parsed = parseFileKey(key);
  const object = parsed && isPublicKind(parsed.kind) ? await getFileBucket().get(key) : null;
  if (!object) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return fileResponse(object, {
    // Keys are never reused, so a cached copy can't go stale.
    "Cache-Control": "public, max-age=31536000, immutable",
    // An SVG opened directly (not via <img>) must not run script on our origin.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
}
