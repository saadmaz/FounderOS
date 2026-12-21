import { NextResponse } from "next/server";
import { contentDisposition, fileResponse, getFileBucket } from "@/lib/files/bucket";
import { normalizeContentType } from "@/lib/files/keys";
import { verifyDownloadParams } from "@/lib/files/links";

export const runtime = "nodejs";

/** Serves a private file. The signature is the authorization - see
 * /api/files/link, the only thing that issues one. */
export async function GET(request: Request) {
  const file = verifyDownloadParams(new URL(request.url).searchParams);
  if (!file) {
    return NextResponse.json({ error: "This link has expired. Open the file from FounderOS again." }, { status: 403 });
  }
  const object = await getFileBucket().get(file.key);
  if (!object) return NextResponse.json({ error: "File not found" }, { status: 404 });

  return fileResponse(object, {
    "Content-Disposition": contentDisposition(
      normalizeContentType(object.httpMetadata?.contentType),
      file.name,
      file.key
    ),
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  });
}
