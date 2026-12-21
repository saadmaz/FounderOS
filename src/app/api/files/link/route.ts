import { NextResponse } from "next/server";
import { verifyRequestUser } from "@/lib/auth/server";
import { authorizeFile, parseFileRef } from "@/lib/files/access";
import { createDownloadPath } from "@/lib/files/links";

export const runtime = "nodejs";

/** Trades the caller's access to a record for a short-lived link to a file on it. */
export async function POST(request: Request) {
  const decoded = await verifyRequestUser(request);
  if (!decoded) {
    return NextResponse.json({ error: "Missing or invalid auth token" }, { status: 401 });
  }
  const ref = parseFileRef(await request.json().catch(() => null));
  if (!ref) return NextResponse.json({ error: "Invalid file reference" }, { status: 400 });

  try {
    const file = await authorizeFile(decoded.uid, ref, "read");
    if (!file) return NextResponse.json({ error: "Not allowed to open this file" }, { status: 403 });
    return NextResponse.json({ url: createDownloadPath(ref.key, file.name) });
  } catch (err) {
    console.error("Failed to create file link:", err);
    return NextResponse.json({ error: "Couldn't open the file" }, { status: 500 });
  }
}
