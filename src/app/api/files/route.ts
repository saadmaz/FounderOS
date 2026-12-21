import { NextResponse } from "next/server";
import { verifyRequestUser } from "@/lib/auth/server";
import { authorizeFile, canUpload, parseFileRef } from "@/lib/files/access";
import { getFileBucket } from "@/lib/files/bucket";
import {
  buildFileKey,
  isAllowedContentType,
  isFileKind,
  isPublicKind,
  maxUploadBytes,
  normalizeContentType,
  publicFilePath,
} from "@/lib/files/keys";

export const runtime = "nodejs";

/** Stores the raw request body in R2 under a server-generated key. */
export async function POST(request: Request) {
  const decoded = await verifyRequestUser(request);
  if (!decoded) {
    return NextResponse.json({ error: "Missing or invalid auth token" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const workspaceId = params.get("workspaceId") ?? "";
  const kind = params.get("kind");
  if (!/^[A-Za-z0-9_-]+$/.test(workspaceId) || !isFileKind(kind)) {
    return NextResponse.json({ error: "Invalid workspaceId or kind" }, { status: 400 });
  }
  const contentType = normalizeContentType(request.headers.get("content-type"));
  if (!isAllowedContentType(kind, contentType)) {
    return NextResponse.json({ error: "Use a PNG, JPG, WebP, GIF, AVIF or SVG image" }, { status: 415 });
  }

  const max = maxUploadBytes(kind);
  const tooLarge = () =>
    NextResponse.json({ error: `File is too large - the limit is ${max / 1024 / 1024} MB` }, { status: 413 });
  if (Number(request.headers.get("content-length") ?? 0) > max) return tooLarge();

  try {
    if (!(await canUpload(decoded.uid, workspaceId, kind))) {
      return NextResponse.json({ error: "Not allowed to upload here" }, { status: 403 });
    }
    const body = await request.arrayBuffer();
    if (body.byteLength > max) return tooLarge();
    if (body.byteLength === 0) return NextResponse.json({ error: "File is empty" }, { status: 400 });

    const key = buildFileKey(workspaceId, kind, params.get("name") ?? "");
    await getFileBucket().put(key, body, {
      httpMetadata: { contentType },
      customMetadata: { uploadedBy: decoded.uid },
    });
    return NextResponse.json({ key, ...(isPublicKind(kind) ? { url: publicFilePath(key) } : {}) }, { status: 201 });
  } catch (err) {
    console.error("File upload failed:", err);
    return NextResponse.json({ error: "Couldn't store the file" }, { status: 500 });
  }
}

/** Deletes a file through the record it's attached to. */
export async function DELETE(request: Request) {
  const decoded = await verifyRequestUser(request);
  if (!decoded) {
    return NextResponse.json({ error: "Missing or invalid auth token" }, { status: 401 });
  }
  const ref = parseFileRef(await request.json().catch(() => null));
  if (!ref) return NextResponse.json({ error: "Invalid file reference" }, { status: 400 });

  try {
    if (!(await authorizeFile(decoded.uid, ref, "delete"))) {
      return NextResponse.json({ error: "Not allowed to delete this file" }, { status: 403 });
    }
    await getFileBucket().delete(ref.key);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("File delete failed:", err);
    return NextResponse.json({ error: "Couldn't delete the file" }, { status: 500 });
  }
}
