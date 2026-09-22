"use client";
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {savingsContextFromState} from '../../lib/meal-savings-account.mjs';
import {projectMealSavings,projectedBatchGroups,validateWeeklyBudget,validateLeftover,savingsRecipeIdentity} from '../../lib/meal-savings.mjs';

type Props={state:unknown;preferences:unknown;onBudget:(budget:number|null)=>void;onBatch:(batch:unknown)=>void;onKeep:(slotId:string,keep:boolean)=>void;onConfirmed:(preferences:unknown)=>void;onLeftover:(record:unknown)=>void;request:(body:{action:'preview'|'confirm';fingerprint?:string},signal:AbortSignal)=>Promise<Response>};
type ProjectionLine={id:string;key:string;dimension:string;used:number|null;remaining:number|null;shortfall:number|null};
type Preview={fingerprint:string;signature:string;changes:{mealId:string;fromRecipeId:string;toRecipeId:string;fromTitle:string;toTitle:string;reason:string}[];noOp:boolean;after:ProjectionLine[]};
export default function MealSavings({state,preferences,onBudget,onBatch,onKeep,onConfirmed,onLeftover,request}:Props) {
  const account=state as {profileId?:string;mealSavingsLeftovers?:{id:string;recipeId:string;servings:number|null;status:string;createdAt:string}[]};
  const prefs=preferences as {weeklyBudget?:number|null;mealBatchGroups?:unknown[]};
  const [budgetDraft,setBudgetDraft]=useState(prefs.weeklyBudget?.toString() || ''),[message,setMessage]=useState('');
  const [pending,setPending]=useState(false),[preview,setPreview]=useState<Preview|null>(null);
  const [origin,setOrigin]=useState(''),[servings,setServings]=useState(''),[created,setCreated]=useState(''),[status,setStatus]=useState(''),[exists,setExists]=useState(false);
  const requestRef=useRef<AbortController|null>(null),saveLock=useRef(false);
  useEffect(()=>()=>requestRef.current?.abort(),[]);
  useEffect(()=>setBudgetDraft(prefs.weeklyBudget?.toString() || ''),[prefs.weeklyBudget]);
  let context=null,projection=null,batches=null,review='';
  try {
    context=savingsContextFromState({...state as object,mealPrefs:preferences},account.profileId);
    projection=projectMealSavings(context);batches=projectedBatchGroups(context);
  } catch {review='Confirm your saved household and recipe records before planning pantry use.';}
  const currentSignature=useRef('');currentSignature.current=context ? JSON.stringify(context) : '';
  const run=async(action:'preview'|'confirm')=>{
    if(!context || requestRef.current) return;
    const captured=currentSignature.current;
    if(action==='confirm' && (!preview || preview.signature!==captured)) {setMessage('Your selections changed. Review a fresh preview first.');setPreview(null);return;}
    const controller=new AbortController();requestRef.current=controller;setPending(true);setMessage('Checking your saved plan…');
    try {
      const response=await request({action,...(action==='confirm' ? {fingerprint:preview!.fingerprint} : {})},controller.signal);
      const raw:unknown=await response.json().catch(()=>null);
      if(!raw || typeof raw!=='object' || Array.isArray(raw)) throw new Error('The server response was incomplete. Your last saved plan is unchanged; retry.');
      const result=raw as {error?:string;message?:string;fingerprint?:string;mealPrefs?:{mealSchedule?:unknown[]};preview?:{signature:string;changes:Preview['changes'];noOp:boolean;after?:{pantryProjection?:ProjectionLine[]}}};
      if(controller.signal.aborted || currentSignature.current!==captured) return;
      if(!response.ok) throw new Error(typeof result.error==='string' ? result.error : 'Optimization could not be completed. Your plan is unchanged.');
      if(action==='preview') {
        if(!result.preview || !Array.isArray(result.preview.changes) || typeof result.fingerprint!=='string') throw new Error('The preview was incomplete. Retry without changing your plan.');
        if(result.preview.signature!==captured) throw new Error('Your latest selections have not finished saving. Wait for the account save, then retry.');
        setPreview({fingerprint:result.fingerprint,signature:captured,changes:result.preview.changes,noOp:result.preview.noOp,after:result.preview.after?.pantryProjection || []});
        setMessage(result.preview.noOp ? 'No safe, quantity-supported meal change is available. Your plan is unchanged; review batch cooking and source confirmations below.' : 'Preview only. Confirm explicitly to replace the listed meal slots.');
      } else {
        if(!result.mealPrefs || !Array.isArray(result.mealPrefs.mealSchedule)) throw new Error('The confirmation response was incomplete. Refresh to retrieve your saved account.');
        onConfirmed(result.mealPrefs);setPreview(null);setMessage(result.message || 'Confirmed meal changes saved.');
      }
    } catch(error) {
      if(!controller.signal.aborted && currentSignature.current===captured) setMessage(error instanceof Error ? error.message : 'Optimization is unavailable. Your plan is unchanged; retry later.');
    } finally {if(requestRef.current===controller) {requestRef.current=null;setPending(false);}}
  };
  const saveBudget=(event:FormEvent)=>{
    event.preventDefault();
    try {const value=validateWeeklyBudget(budgetDraft.trim()==='' ? null : Number(budgetDraft));onBudget(value);setPreview(null);setMessage('Budget recorded for this account. Wait for saving to finish before requesting optimization. Nutrition targets and restrictions are unchanged.');}
    catch(error) {setMessage(error instanceof Error ? error.message : 'Check your budget.');}
  };
  const saveLeftover=(event:FormEvent)=>{
    event.preventDefault();if(saveLock.current || !context) return;
    try {
      const entry=context.entries.find((item:{id:string})=>item.id===origin);
      if(!exists || !entry || !status || !created) throw new Error('Choose a source meal, enter its actual creation time and status, and confirm the leftovers exist.');
      if(!Number.isFinite(new Date(created).getTime()) || new Date(created).getTime()>Date.now()) throw new Error('Enter the actual preparation time, not a future date.');
      const record={id:crypto.randomUUID(),ownerId:account.profileId,recipeId:entry.recipe.id,recipeFingerprint:savingsRecipeIdentity(entry.recipe),originMealId:entry.id,
        createdAt:new Date(created).toISOString(),servings:servings.trim()==='' ? null : Number(servings),status};
      validateLeftover(record,account.profileId,context.entries.map((item:{recipe:unknown})=>item.recipe));
      saveLock.current=true;onLeftover(record);setOrigin('');setServings('');setCreated('');setStatus('');setExists(false);setPreview(null);
      setMessage('Leftovers recorded for this account; account saving is pending. No pantry stock was deducted.');
    } catch(error) {setMessage(error instanceof Error ? error.message : 'Check the leftover details. Nothing was changed.');}
    finally {saveLock.current=false;}
  };
  return <section className="meal-savings-panel" aria-labelledby="meal-savings-title">
    <span>USE MORE · WASTE LESS</span><h3 id="meal-savings-title">Pantry, leftovers & weekly budget</h3>
    <p>These are projections—not automatic deductions. Only confirmed quantities and exact saved recipes count. Prices and dollar savings stay unavailable without a reliable basket quote.</p>
    <form onSubmit={saveBudget}><label>Optional weekly grocery budget (USD)
      <input type="number" min="0.01" step="0.01" inputMode="decimal" value={budgetDraft} onChange={event=>setBudgetDraft(event.target.value)} placeholder="Leave blank for no budget" />
    </label><button type="submit">Save budget</button></form>
    {review && <p>{review}</p>}
    {projection && <>
      <p>Basket estimate: <b>{projection.prices.total===null ? 'Not available' : `$${projection.prices.total.toFixed(2)} product subtotal`}</b>. {projection.budgetEffect ? `Known product subtotal is ${projection.budgetEffect.variance>0 ? 'over' : 'within'} your budget.` : 'Budget comparison needs complete reliable pricing.'} Cost per serving: not available without complete measured ingredient prices.</p>
      <details><summary>Projected pantry use & missing quantities</summary>
        <ul>{projection.pantryProjection.map((item:{id:string;key:string;used:number|null;remaining:number|null;shortfall:number|null;dimension:string})=><li key={item.id}>
          <b>{item.key}</b> · {item.used===null ? 'Quantity needs confirmation' : `${item.used.toFixed(2)} ${item.dimension==='mass'?'g':item.dimension==='volume'?'ml':item.dimension} projected used; ${item.remaining?.toFixed(2)} remaining; ${item.shortfall?.toFixed(2)} shortfall`}
        </li>)}</ul>
        {!projection.pantryProjection.length && <p>No confirmed cooking quantities yet. Open a complete saved recipe and confirm its original yield.</p>}
        {projection.notices.map((notice:string)=><p key={notice}>{notice}</p>)}
      </details>
      <details><summary>Batch-cooking opportunities</summary>
        {batches?.length ? batches.map((batch:{recipeId:string;servings:number;mealIds:string[];scalingMultiplier:number})=><p key={batch.recipeId}>{batch.mealIds.length} existing meal slots · {batch.servings} total servings · scale the original recipe ×{batch.scalingMultiplier.toFixed(2)}. No extra leftover servings are assumed.
          <button disabled={(prefs.mealBatchGroups || []).some(group=>JSON.stringify(group)===JSON.stringify(batch))} onClick={()=>{onBatch(batch);setMessage('Batch preference recorded; wait for account saving. Ingredients cover only the existing slots, with no assumed leftovers.');}}>Plan this exact batch</button>
        </p>) : <p>No repeated exact recipe with a confirmed yield to batch yet.</p>}
      </details>
      <details><summary>Keep meals you like</summary>
        {context?.entries.map((entry:{id:string;locked:boolean;manual:boolean;recipe:{title:string}})=><p key={entry.id}>{entry.recipe.title} · {entry.manual ? 'Manually selected — preserved' : <button disabled={!context.lockChoicesValid} aria-pressed={entry.locked} onClick={()=>{onKeep(entry.id,!entry.locked);setPreview(null);}}>{entry.locked?'Kept — allow changes':'Keep this meal'}</button>}</p>)}
      </details>
      <button disabled={pending || !context?.entries.length} onClick={()=>void run('preview')}>{pending ? 'Checking saved plan…' : 'Optimize My Week — preview'}</button>
    </>}
    {preview && <div><h4>Proposed meal changes</h4>
      <ul>{preview.changes.map(change=><li key={change.mealId}>{change.fromTitle} → {change.toTitle} · {change.reason}</li>)}</ul>
      <details><summary>Projected quantities after these changes</summary><ul>{preview.after.map(item=><li key={item.id}>{item.key} · {item.shortfall===null?'Confirm quantity':`${item.shortfall.toFixed(2)} ${item.dimension==='mass'?'g':item.dimension==='volume'?'ml':item.dimension} to buy`} · pantry {item.used===null?'use unknown':`${item.used.toFixed(2)} projected used`}</li>)}</ul></details>
      {!preview.noOp && <button disabled={pending || preview.signature!==currentSignature.current} onClick={()=>void run('confirm')}>Confirm these changes</button>}
      <button disabled={pending} onClick={()=>setPreview(null)}>Discard preview</button>
      <p>Pantry, actual leftovers, purchase checkmarks and nutrition targets are unchanged. Dollar savings: not available.</p>
    </div>}
    <details><summary>Record leftovers you already have</summary><form onSubmit={saveLeftover}>
      <label>Original saved meal<select value={origin} onChange={event=>setOrigin(event.target.value)} required><option value="">Choose a source meal</option>{context?.entries.map((entry:{id:string;recipe:{title:string}})=><option key={entry.id} value={entry.id}>{entry.recipe.title} · slot {entry.id}</option>)}</select></label>
      <label>Remaining servings (blank means unknown)<input type="number" min="0" max="1000" step="0.25" value={servings} onChange={event=>setServings(event.target.value)} /></label>
      <label>Actual preparation date and time<input type="datetime-local" value={created} onChange={event=>setCreated(event.target.value)} required /></label>
      <label>Current status<select value={status} onChange={event=>setStatus(event.target.value)} required><option value="">Choose status</option>{['available','used','discarded','review'].map(value=><option key={value} value={value}>{value==='review'?'Needs review':value.charAt(0).toUpperCase()+value.slice(1)}</option>)}</select></label>
      <label><input type="checkbox" checked={exists} onChange={event=>setExists(event.target.checked)} />I confirm these leftovers exist; this is not a projected surplus.</label>
      <button type="submit" disabled={!exists || !origin || !created || !status}>Record leftovers</button>
      <p>No expiry date is guessed. Follow the original recipe’s storage guidance; mark uncertain leftovers Needs review.</p>
    </form></details>
    {Array.isArray(account.mealSavingsLeftovers) && account.mealSavingsLeftovers.length ? <details><summary>Recorded leftovers</summary><ul>{account.mealSavingsLeftovers.filter(record=>{try {validateLeftover(record,account.profileId,context?.recipes || []);return true;} catch {return false;}}).map(record=><li key={record.id}>{record.recipeId} · {record.servings===null?'Servings unknown':`${record.servings} servings`} · {record.status}
      <form onSubmit={event=>{event.preventDefault();const raw=new FormData(event.currentTarget).get('servings');const value=typeof raw==='string' && raw.trim()!=='' ? Number(raw) : null;try {const updated={...record,servings:value};validateLeftover(updated,account.profileId,context?.recipes || []);onLeftover(updated);setPreview(null);setMessage('Remaining servings recorded; account saving is pending.');} catch {setMessage('Enter zero or a positive serving quantity, or leave it unknown.');}}}>
        <label>Remaining servings for {record.recipeId}<input name="servings" type="number" min="0" max="1000" step="0.25" defaultValue={record.servings ?? ''} /></label><button type="submit">Save remaining servings</button>
      </form>
      {record.status==='available' && <><button onClick={()=>{onLeftover({...record,status:'used'});setPreview(null);}}>Mark used</button><button onClick={()=>{onLeftover({...record,status:'review'});setPreview(null);}}>Needs review</button></>}
    </li>)}</ul></details> : null}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
