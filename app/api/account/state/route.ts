import {readBoundedText,AdmissionError} from '../../../../lib/request-admission.mjs';
import { eq } from "drizzle-orm";
import {env} from 'cloudflare:workers';
import {accountRevision,validAccountRevision,accountCasStatement} from '../../../../lib/account-revision.mjs';
import { getDb } from "../../../../db";
import { profiles } from "../../../../db/schema";
import { persistedAccountState } from "../../../../lib/account-state.mjs";
import {assertSafeAccountJson, MAX_ACCOUNT_BYTES, prepareAccountHistorySave} from "../../../../lib/history-preservation.mjs";
import {prepareMealSavingsSave} from '../../../../lib/meal-savings-account.mjs';
import {
  verifiedUser,
  verifiedUserState,
} from "../../../../lib/supabase-auth-server";

export const dynamic = "force-dynamic";

const noStore = { "cache-control": "private, no-store" };
class AccountIdentityChanged extends Error {}
class AccountConflict extends Error {}
async function writeAccount(profile:typeof profiles.$inferSelect,owner:string,original:string|null,next:string,name:string|null,email:string|null) {
 if(!env.DB) throw new Error('Account storage unavailable.');
 const statement=accountCasStatement(profile.id,owner,original,next,name,email,new Date().toISOString());
 const changed=await env.DB.prepare(statement.sql).bind(...statement.params).all();
 return changed.results.length===1;
}

async function accountProfile(request: Request) {
  const user = await verifiedUser(request);
  if (!user) return null;
  const expectedUser=request.headers.get('x-flowhf-expected-user');
  if(expectedUser && expectedUser!==user.id) throw new AccountIdentityChanged();
  const db = getDb();
  const rows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.authUserId, user.id))
    .limit(1);
  let profile = rows[0];
  if (!profile) {
    const id = `profile_${user.id}`;
    await db
      .insert(profiles)
      .values({
        id,
        authUserId: user.id,
        verifiedEmail: user.email?.trim().toLowerCase() || null,
        displayName:
          String(user.user_metadata?.display_name || "").trim() || null,
      })
      .onConflictDoNothing({ target: profiles.authUserId });
    profile = (
      await db
        .select()
        .from(profiles)
        .where(eq(profiles.authUserId, user.id))
        .limit(1)
    )[0];
  }
  return { user, profile, db };
}

export async function GET(request: Request) {
  try {
    const account = await accountProfile(request);
    if (!account)
      return Response.json(
        { error: "Authentication required." },
        { status: 401, headers: noStore },
      );
    let state: Record<string, unknown> | null = null;
    let original=account.profile.preferencesJson;
    let importStatus='authoritative';
    if (account.profile?.preferencesJson) {
      try {
        state = JSON.parse(account.profile.preferencesJson);
        if(!state || typeof state!=='object' || Array.isArray(state)) throw new Error('Saved state needs review.');
      } catch {
        // An unreadable existing record is not an empty account. Fail closed
        // so client bootstrap cannot overwrite it with initial defaults.
        throw new Error("Saved account state is unreadable.");
      }
    }
    if (!state) {
      // One-time, ownership-checked import for existing accounts. D1 becomes the
      // sole authoritative store after this write; no browser cache is adopted.
      // Only a successful lookup with no row means a genuinely empty account.
      // Provider/permission failures must retain the recoverable error state.
      state = await verifiedUserState(request, account.user.id);
      if (state && account.profile) {
        state = persistedAccountState(state, {
          userId: account.user.id,
          email: account.user.email,
        });
        state={...state,accountImportProvenance:{source:'verified-legacy-store',completedAt:new Date().toISOString()}};
        const imported=assertSafeAccountJson(state);
        const won=await writeAccount(account.profile,account.user.id,original,imported,typeof state.name==='string'?state.name:account.profile.displayName,account.user.email?.trim().toLowerCase() || null);
        if(won) {original=imported;importStatus='imported';}
        else {
          const latest=(await account.db.select().from(profiles).where(eq(profiles.authUserId,account.user.id)).limit(1))[0];
          if(!latest) throw new Error('Account unavailable.');
          original=latest.preferencesJson;state=original?JSON.parse(original):null;importStatus='stale-import-rejected';
          if(original && (!state || typeof state!=='object' || Array.isArray(state))) throw new Error('Saved state needs review.');
        }
      }
    }
    return Response.json(
      {
        owner:account.user.id,revision:await accountRevision(account.user.id,original),importStatus,
        state: state
          ? persistedAccountState(state, {
              userId: account.user.id,
              email: account.user.email,
            })
          : null,
      },
      { headers: noStore },
    );
  } catch (error) {
    if(error instanceof AccountIdentityChanged)
      return Response.json({error:'The signed-in account changed. Reload before continuing.'},{status:409,headers:noStore});
    console.error("account state load failed");
    return Response.json(
      { error: "Your account data could not be loaded. Please retry." },
      { status: 503, headers: noStore },
    );
  }
}

export async function PUT(request: Request) {
  try {
    const account = await accountProfile(request);
    if (!account?.profile)
      return Response.json(
        { error: "Authentication required." },
        { status: 401, headers: noStore },
      );
    const expectedUser = request.headers.get("x-flowhf-expected-user");
    if (expectedUser && expectedUser !== account.user.id)
      return Response.json(
        {
          error:
            "The signed-in account changed before this save completed. Retry from the current account.",
        },
        { status: 409, headers: noStore },
      );
    const payload = await readBoundedText(request,MAX_ACCOUNT_BYTES);
    if (new TextEncoder().encode(payload).length > MAX_ACCOUNT_BYTES)
      return Response.json({error:"Saved data exceeds the supported size. Nothing was changed."},{status:413,headers:noStore});
    const body = (() => {try {return JSON.parse(payload);} catch {return null;}})() as {
      state?: Record<string, unknown>;
      expectedRevision?:string;
    } | null;
    if (!body?.state || typeof body.state !== "object" || Array.isArray(body.state))
      return Response.json(
        { error: "A valid account state is required." },
        { status: 400, headers: noStore },
      );
    if(body.state.profileId!=null && body.state.profileId!==account.user.id)
      throw new AccountIdentityChanged();
    if(!validAccountRevision(body.expectedRevision)) return Response.json({error:'Reload your account before saving. A server revision is required.'},{status:409,headers:noStore});
    if(body.expectedRevision!==await accountRevision(account.user.id,account.profile.preferencesJson)) throw new AccountConflict();
    const previous = account.profile.preferencesJson ? JSON.parse(account.profile.preferencesJson) : {};
    const state = prepareMealSavingsSave(persistedAccountState(prepareAccountHistorySave(body.state,previous), {
      userId: account.user.id,
      email: account.user.email,
    }),previous,account.user.id);
    if(previous.accountImportProvenance) state.accountImportProvenance=previous.accountImportProvenance;
    else delete state.accountImportProvenance;
    const savedJson=assertSafeAccountJson(state);
    const won=await writeAccount(account.profile,account.user.id,account.profile.preferencesJson,savedJson,typeof state.name==='string'?state.name.trim().slice(0,80)||null:account.profile.displayName,account.user.email?.trim().toLowerCase()||null);
    if(!won) throw new AccountConflict();
    return Response.json({ state,owner:account.user.id,revision:await accountRevision(account.user.id,savedJson) }, { headers: noStore });
  } catch (error) {
    if(error instanceof AdmissionError)return Response.json({error:error.message},{status:error.status,headers:noStore});
    if(error instanceof AccountConflict) return Response.json({error:'Newer account data exists. Nothing was overwritten. Reload it and review your unsaved changes.',code:'ACCOUNT_REVISION_CONFLICT'},{status:409,headers:noStore});
    if(error instanceof AccountIdentityChanged)
      return Response.json({error:'The signed-in account changed. Reload before continuing.'},{status:409,headers:noStore});
    if (error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError)
      return Response.json({error:error instanceof RangeError ? "Saved history exceeds supported limits. Nothing was changed. Please contact support to preserve and review it." : "Saved data needs review before it can be saved. Nothing was changed. Please retry or contact support."},{status:error instanceof RangeError ? 413 : 400,headers:noStore});
    console.error("account state save failed");
    return Response.json(
      {
        error:
          "Your changes could not be saved. They remain open so you can retry.",
      },
      { status: 503, headers: noStore },
    );
  }
}
