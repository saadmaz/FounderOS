import { NextResponse } from "next/server";
import { verifyRequestUser } from "@/lib/auth/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getAppUrl } from "@/lib/email/app-url";
import { inviteEmail } from "@/lib/email/messages";
import { sendEmail } from "@/lib/email/send";
import { roleLabel as labelFor, type Role } from "@/lib/types";

export const runtime = "nodejs";

function roleLabel(role: string, companyName?: string): string {
  const label = labelFor(role as Role);
  return role === "cofounder" && companyName ? `${label} of ${companyName}` : label;
}

/**
 * Sends the invite email for an invite doc that was already created
 * client-side (Firestore rules already gated that create to owner/admin of
 * the target workspace). This route's only job is proving the caller asking
 * to send the email is the same person who created that invite - it doesn't
 * re-check workspace role, since the doc couldn't exist otherwise.
 */
export async function POST(request: Request) {
  const decoded = await verifyRequestUser(request);
  if (!decoded) {
    return NextResponse.json({ error: "Missing or invalid auth token" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const inviteId = typeof body?.inviteId === "string" ? body.inviteId : null;
  if (!inviteId) {
    return NextResponse.json({ error: "inviteId is required" }, { status: 400 });
  }

  try {
    const db = getAdminFirestore();
    const snap = await db.doc(`invites/${inviteId}`).get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Invite not found" }, { status: 404 });
    }
    const invite = snap.data() as {
      workspaceName: string;
      email: string;
      role: string;
      invitedBy: string;
      invitedByName: string;
      companyName?: string;
      status: string;
    };
    if (invite.invitedBy !== decoded.uid) {
      return NextResponse.json({ error: "Not authorized to send this invite" }, { status: 403 });
    }
    if (invite.status !== "pending") {
      return NextResponse.json({ error: "Invite is no longer pending" }, { status: 400 });
    }

    const link = `${getAppUrl()}/invite/${inviteId}`;
    await sendEmail(
      invite.email,
      inviteEmail(invite.workspaceName, invite.invitedByName, roleLabel(invite.role, invite.companyName), link)
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Failed to send invite email:", err);
    return NextResponse.json({ error: "Couldn't send the invite email" }, { status: 500 });
  }
}
