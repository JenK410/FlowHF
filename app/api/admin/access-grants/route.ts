import { and, eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { accessGrants, profiles } from "../../../../db/schema";
import { isFlowHFOwner, verifiedUser } from "../../../../lib/supabase-auth-server";

const allowedKinds = new Set(["qa", "qa_payment"] as const);

export async function POST(request: Request) {
  const administrator = await verifiedUser(request);
  if (!isFlowHFOwner(administrator)) return Response.json({ error: "Administrator access required." }, { status: 403 });
  const body = await request.json().catch(() => ({})) as { email?: string; kind?: "qa" | "qa_payment"; note?: string; expiresAt?: string };
  const email = body.email?.trim().toLowerCase() || "";
  if (!email.includes("@") || !body.kind || !allowedKinds.has(body.kind)) return Response.json({ error: "A valid account email and grant kind are required." }, { status: 400 });
  if (body.expiresAt && !Number.isFinite(new Date(body.expiresAt).getTime())) return Response.json({ error: "Expiration must be a valid date." }, { status: 400 });
  const db = getDb();
  const profile = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.verifiedEmail, email)).limit(1);
  if (!profile[0]) return Response.json({ error: "That verified account has not signed in yet." }, { status: 404 });
  await db.insert(accessGrants).values({
    id: crypto.randomUUID(), profileId: profile[0].id, kind: body.kind,
    note: body.note?.trim().slice(0, 240) || null, expiresAt: body.expiresAt || null,
    createdBy: administrator!.id, updatedAt: new Date().toISOString(),
  }).onConflictDoUpdate({
    target: [accessGrants.profileId, accessGrants.kind],
    set: { note: body.note?.trim().slice(0, 240) || null, expiresAt: body.expiresAt || null,
      createdBy: administrator!.id, updatedAt: new Date().toISOString() },
  });
  return Response.json({ ok: true, email, kind: body.kind }, { headers: { "cache-control": "private, no-store" } });
}

export async function DELETE(request: Request) {
  const administrator = await verifiedUser(request);
  if (!isFlowHFOwner(administrator)) return Response.json({ error: "Administrator access required." }, { status: 403 });
  const body = await request.json().catch(() => ({})) as { email?: string; kind?: "qa" | "qa_payment" };
  const email = body.email?.trim().toLowerCase() || "";
  if (!body.kind || !allowedKinds.has(body.kind)) return Response.json({ error: "Grant kind required." }, { status: 400 });
  const profile = await getDb().select({ id: profiles.id }).from(profiles).where(eq(profiles.verifiedEmail, email)).limit(1);
  if (profile[0]) await getDb().delete(accessGrants).where(and(eq(accessGrants.profileId, profile[0].id), eq(accessGrants.kind, body.kind)));
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}
