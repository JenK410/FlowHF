import {readBoundedText,qualifiedJson,AdmissionError} from "../../../../lib/request-admission.mjs";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { accessGrants, profiles } from "../../../../db/schema";
import { isFlowHFOwner, verifiedUser } from "../../../../lib/supabase-auth-server";

const privateHeaders={"cache-control":"private, no-store"};
const allowedKinds = new Set(["qa", "qa_payment"] as const);

export async function POST(request: Request) {
 try {
  const administrator = await verifiedUser(request);
  if (!isFlowHFOwner(administrator)) return Response.json({ error: "Administrator access required." }, { status: 403, headers: privateHeaders });
  const body = qualifiedJson(await readBoundedText(request,4096)) as { email?: string; kind?: "qa" | "qa_payment"; note?: string; expiresAt?: string };
  if(!body || typeof body!=="object" || Array.isArray(body) || typeof body.email!=="string" || body.email.length>320)throw new AdmissionError("Enter a valid target account email.");
  const email = body.email.trim().toLowerCase();
  if (!email.includes("@") || !body.kind || !allowedKinds.has(body.kind)) return Response.json({ error: "A valid account email and grant kind are required." }, { status: 400, headers: privateHeaders });
  if(body.note!==undefined && (typeof body.note!=="string"||body.note.length>240))throw new AdmissionError("Grant note must contain at most 240 characters.");
  if(body.expiresAt!==undefined && (typeof body.expiresAt!=="string"||body.expiresAt.length>40))throw new AdmissionError("Expiration must be a valid date.");
  if (body.expiresAt && !Number.isFinite(new Date(body.expiresAt).getTime())) return Response.json({ error: "Expiration must be a valid date." }, { status: 400, headers: privateHeaders });
  const db = getDb();
  const profile = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.verifiedEmail, email)).limit(1);
  if (!profile[0]) return Response.json({ error: "That verified account has not signed in yet." }, { status: 404, headers: privateHeaders });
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
 }catch(error){return Response.json({error:error instanceof AdmissionError?error.message:"Grant management is temporarily unavailable. Please retry."},{status:error instanceof AdmissionError?error.status:503,headers:privateHeaders});}
}

export async function DELETE(request: Request) {
 try {
  const administrator = await verifiedUser(request);
  if (!isFlowHFOwner(administrator)) return Response.json({ error: "Administrator access required." }, { status: 403, headers: privateHeaders });
  const body = qualifiedJson(await readBoundedText(request,4096)) as { email?: string; kind?: "qa" | "qa_payment" };
  if(!body || typeof body!=="object" || Array.isArray(body) || typeof body.email!=="string" || body.email.length>320)throw new AdmissionError("Enter a valid target account email.");
  const email = body.email.trim().toLowerCase();
  if (!body.kind || !allowedKinds.has(body.kind)) return Response.json({ error: "Grant kind required." }, { status: 400, headers: privateHeaders });
  const profile = await getDb().select({ id: profiles.id }).from(profiles).where(eq(profiles.verifiedEmail, email)).limit(1);
  if (profile[0]) await getDb().delete(accessGrants).where(and(eq(accessGrants.profileId, profile[0].id), eq(accessGrants.kind, body.kind)));
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
 }catch(error){return Response.json({error:error instanceof AdmissionError?error.message:"Grant management is temporarily unavailable. Please retry."},{status:error instanceof AdmissionError?error.status:503,headers:privateHeaders});}
}
