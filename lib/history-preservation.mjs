import {projectWorkoutHistory} from './workout-history.mjs';
import {localDayForTimestamp} from './user-calendar.mjs';
import {prepareMetricHistorySave} from './progress-records.mjs';
import {prepareWorkoutFeedbackSave,validateWorkoutFeedback} from './workout-feedback.mjs';
import {prepareDayEventSave} from './day-adaptation.mjs';
export {localDayForTimestamp} from './user-calendar.mjs';

export const MAX_ACCOUNT_BYTES = 2 * 1024 * 1024;
const unsafeKeys = new Set(['__proto__','prototype','constructor','access_token','refresh_token','subscriptionStatus','subscriptionAccess','subscriptionTier','subscriptionCheckedAt','subscriptionCurrentPeriodEnd','subscriptionCancelAtPeriodEnd','subscriptionCancelAt','owner','admin','isAdmin','entitlement','qaBypass']);
export function assertSafeAccountJson(value) {
  const visit = (item, depth = 0) => {
    if (depth > 32) throw new TypeError('Saved data is nested too deeply.');
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return;
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (!item || typeof item !== 'object') throw new TypeError('Saved data must contain only valid JSON values.');
    if (!Array.isArray(item) && ![Object.prototype,null].includes(Object.getPrototypeOf(item))) throw new TypeError('Saved data must be plain JSON.');
    for (const [key, child] of Object.entries(item)) {
      if (unsafeKeys.has(key)) throw new TypeError('Saved history contains an unsupported security field.');
      if (child === undefined && !Array.isArray(item)) continue;
      visit(child,depth+1);
    }
  };
  visit(value);
  const json=JSON.stringify(value);
  if (new TextEncoder().encode(json).length > MAX_ACCOUNT_BYTES) throw new RangeError('Saved data exceeds the supported size. Nothing was changed.');
  return json;
}
function preserve(records, review, source, eligible) {
  if (!Array.isArray(records)) records=records == null ? [] : [records];
  if (!Array.isArray(review)) throw new TypeError('Saved history review data is malformed.');
  if (records.length + review.length > 10000) throw new RangeError('Too many saved history records. Nothing was changed.');
  const entries=[], keys=new Set();
  const add=(raw,reason)=>{
    const rawJson=assertSafeAccountJson(raw);
    if (new TextEncoder().encode(rawJson).length > 128*1024) throw new RangeError('A history record exceeds the supported size. Nothing was changed.');
    const key=`${source}:${rawJson}`;
    if (!keys.has(key)) {keys.add(key);entries.push({source,reason,sourceId:typeof raw?.id==='string' ? raw.id : null,rawJson});}
  };
  for (const entry of review) {
    if (!entry || entry.source!==source || typeof entry.rawJson!=='string' || typeof entry.reason!=='string') throw new TypeError('Saved history review data is malformed.');
    add(JSON.parse(entry.rawJson),entry.reason);
  }
  const qualified=[], seen=new Map();
  for (const record of records) {
    const rawJson=assertSafeAccountJson(record);
    if (new TextEncoder().encode(rawJson).length > 128*1024) throw new RangeError('A history record exceeds the supported size. Nothing was changed.');
    if (!eligible(record)) {add(record,'Completion, timestamps, measured values, or identity needs review.');continue;}
    const id=record.id || rawJson;
    if (seen.has(id)) {if(seen.get(id)!==rawJson) add(record,'Conflicting duplicate identity; original qualified record retained.');continue;}
    seen.set(id,rawJson);qualified.push(record);
  }
  assertSafeAccountJson(entries);
  return {records:qualified,review:entries};
}
export function preserveWorkoutHistory(records, review = [], now = Date.now()) {
  return preserve(records,review,'workoutSessions',record=>projectWorkoutHistory([record],now).sessions.length===1);
}
export function preserveCheckinHistory(records, review = [], now = Date.now()) {
  return preserve(records,review,'checkins',record=>record && Number.isFinite(Date.parse(record.date)) && Date.parse(record.date)<=now &&
    [record.score,record.energy].every(value=>Number.isInteger(value) && value>=1 && value<=10));
}
export function preserveWorkoutFeedback(records,review=[],sessions=[],now=Date.now()) {
  return preserve(records,review,'workoutFeedback',record=>{try{validateWorkoutFeedback(record,sessions,now);return true;}catch{return false;}});
}
export function checkinRecordDay(record, fallbackTimeZone) {
  return localDayForTimestamp(record.date,record.timeZone || fallbackTimeZone);
}
export function validateNewCheckin(record, now = Date.now()) {
  if (!record || typeof record.id!=='string' || !record.id.trim() || record.id.length>128 ||
      typeof record.date!=='string' || !Number.isFinite(Date.parse(record.date)) || Date.parse(record.date)>now ||
      ![record.score,record.energy].every(value=>Number.isInteger(value) && value>=1 && value<=10) ||
      typeof record.timeZone!=='string' || typeof record.localDay!=='string') throw new TypeError('Check-ins require a valid identity, timestamp and 1–10 ratings.');
  if (localDayForTimestamp(record.date,record.timeZone)!==record.localDay) throw new TypeError('Check-in day does not match its timestamp and time zone.');
  for (const key of ['strength','balance','mobility','difficulty']) if(record[key]!==undefined &&
    (!Number.isInteger(record[key]) || record[key]<1 || record[key]>10)) throw new TypeError('Check-in ratings must be whole numbers from 1 to 10.');
  if (record.notes!==undefined && (typeof record.notes!=='string' || record.notes.length>2000)) throw new TypeError('Check-in notes must be text of at most 2000 characters.');
  assertSafeAccountJson(record);
  return record;
}
// Previous data is supplied only by the verified account's server-owned row.
export function prepareAccountHistorySave(input, previous = {}, now = Date.now()) {
  const recordList=value=>Array.isArray(value) ? value : value==null ? [] : [value];
  if (input.checkins != null && !Array.isArray(input.checkins)) throw new TypeError('New check-in data must be a list.');
  const incoming=Array.isArray(input.checkins) ? input.checkins : [];
  const prior=recordList(previous.checkins);
  const snapshots=new Set(prior.map(record=>JSON.stringify(record)));
  for(const record of incoming) {
    if (snapshots.has(JSON.stringify(record))) continue; // Preserve legacy data without reclassifying it as a new submission.
    validateNewCheckin(record,now);
    const sameID=prior.find(p=>p?.id===record.id);
    if (sameID) throw new TypeError('This check-in identity already belongs to a different saved record.');
    if (prior.some(p=>{try{return checkinRecordDay(p,record.timeZone)===record.localDay;}catch{return false;}}))
      throw new TypeError('A check-in is already saved for this local day.');
  }
  const seenNewDays=new Set();
  for(const record of incoming) {
    if(snapshots.has(JSON.stringify(record))) continue;
    const key=record.localDay;
    if(seenNewDays.has(key)) throw new TypeError('Only one new check-in per local day can be saved.');
    seenNewDays.add(key);
  }
  const combined={...prepareMetricHistorySave(input,previous,now),
    workoutSessions:[...recordList(previous.workoutSessions),...recordList(input.workoutSessions)],
    workoutHistoryReview:[...(previous.workoutHistoryReview || []),...(input.workoutHistoryReview || [])],
    checkins:[...prior,...incoming],
    checkinHistoryReview:[...(previous.checkinHistoryReview || []),...(input.checkinHistoryReview || [])]};
  const feedback=prepareWorkoutFeedbackSave(combined,previous,now);
  const preserved=preserveWorkoutFeedback(feedback.workoutFeedback,[...(previous.workoutFeedbackReview || []),...(input.workoutFeedbackReview || [])],combined.workoutSessions,now);
  return prepareDayEventSave({...feedback,workoutFeedback:preserved.records,workoutFeedbackReview:preserved.review},previous,now);
}
