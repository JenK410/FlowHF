import {localDayForTimestamp,localWeekStart} from './user-calendar.mjs';
import {projectWorkoutHistory} from './workout-history.mjs';
export const MEASUREMENT_KINDS=['waist','hips','chest','upper arm','thigh'];
export function normalizedMetric(value,unit,kind) {
  if (!Number.isFinite(value) || value<=0) throw new TypeError('Enter a positive number.');
  const weight=kind==='weight';
  if (!(weight ? ['kg','lb'] : ['cm','in']).includes(unit)) throw new TypeError('Choose a supported unit.');
  if (!weight && !MEASUREMENT_KINDS.includes(kind)) throw new TypeError('Choose a measurement area.');
  const normalizedValue=value*(unit==='lb' ? 0.45359237 : unit==='in' ? 2.54 : 1);
  if (normalizedValue<(weight ? 20 : 1)-1e-6 || normalizedValue>(weight ? 500 : 400)+1e-6)
    throw new TypeError(weight ? 'The supported recording range is 20–500 kg (44.1–1102.3 lb). Please review the value and unit.' : 'The supported recording range is 1–400 cm. Please review the value and unit.');
  return {normalizedValue,normalizedUnit:weight ? 'kg' : 'cm'};
}
export function validateMetricRecord(record,now=Date.now()) {
  if(!record || typeof record.id!=='string' || !record.id.trim() || record.id.length>128 ||
    typeof record.date!=='string' || !Number.isFinite(Date.parse(record.date)) || Date.parse(record.date)>now ||
    typeof record.timeZone!=='string' || localDayForTimestamp(record.date,record.timeZone)!==record.localDay)
    throw new TypeError('This entry needs a valid identity, timestamp and local time zone.');
  const normalized=normalizedMetric(record.value,record.unit,record.kind);
  if(record.normalizedValue!==undefined && (!Number.isFinite(record.normalizedValue) || Math.abs(record.normalizedValue-normalized.normalizedValue)>1e-6)) throw new TypeError('The recorded unit conversion does not match the supplied value.');
  if(record.normalizedUnit!==undefined && record.normalizedUnit!==normalized.normalizedUnit) throw new TypeError('The normalized unit does not match this entry.');
  if(record.notes!==undefined && (typeof record.notes!=='string' || record.notes.length>2000)) throw new TypeError('Notes must be text of at most 2000 characters.');
  return {...record,...normalized};
}
export function projectMetricHistory(records=[],now=Date.now()) {
  const valid=[],review=[],seen=new Set();
  for(const record of Array.isArray(records) ? records : records==null ? [] : [records]) {
    try {const normalized=validateMetricRecord(record,now);if(!seen.has(record.id)){seen.add(record.id);valid.push(normalized);}}
    catch {review.push(record);}
  }
  valid.sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  return {valid,review};
}
export function appendMetricRecord(records,record,now=Date.now()) {
  const normalized=validateMetricRecord(record,now);
  const prior=records.find(entry=>entry?.id===record.id);
  if(prior) {
    if(JSON.stringify(validateMetricRecord(prior,now))!==JSON.stringify(normalized)) throw new TypeError('This identity already belongs to a different entry.');
    return records;
  }
  return [...records,normalized];
}
export function prepareMetricHistorySave(input,previous,now=Date.now()) {
  const result={...input};
  for(const [key,weight] of [['weightHistory',true],['measurementHistory',false]]) {
    if(input[key]!==undefined && input[key]!==null && !Array.isArray(input[key])) throw new TypeError('Progress history must be a list.');
    const old=Array.isArray(previous[key]) ? previous[key] : previous[key]==null ? [] : [previous[key]];
    const incoming=input[key] || [];
    const seen=new Set(old.map(entry=>JSON.stringify(entry)));
    const incomingIDs=new Map();
    for(const entry of incoming) {
      if(seen.has(JSON.stringify(entry))) continue;
      validateMetricRecord(entry,now);
      if(incomingIDs.has(entry.id) && incomingIDs.get(entry.id)!==JSON.stringify(entry)) throw new TypeError('A progress identity cannot represent two different entries.');
      incomingIDs.set(entry.id,JSON.stringify(entry));
      if((entry.kind==='weight')!==weight) throw new TypeError('This entry belongs to a different progress category.');
      if(old.some(record=>record?.id===entry.id)) throw new TypeError('This progress identity already belongs to a saved entry.');
    }
    if(old.length || incoming.length) result[key]=[...new Map([...old,...incoming].map(entry=>[JSON.stringify(entry),entry])).values()];
    else if(previous[key]===null && input[key]===undefined) result[key]=null;
  }
  return result;
}
export function weeklyFlowReview(state,now=Date.now(),timeZone='UTC') {
  const start=localWeekStart(now,timeZone),today=localDayForTimestamp(now,timeZone);
  const sessions=projectWorkoutHistory(state.workoutSessions || [],now).sessions.filter(s=>localDayForTimestamp(s.completedAt,timeZone)>=start);
  const checkins=(Array.isArray(state.checkins) ? state.checkins : []).filter(record=>record && Number.isFinite(Date.parse(record.date)) && Date.parse(record.date)<=now &&
    [record.score,record.energy].every(value=>Number.isInteger(value) && value>=1 && value<=10) && localDayForTimestamp(record.date,timeZone)>=start);
  const mean=key=>checkins.length ? checkins.reduce((sum,entry)=>sum+entry[key],0)/checkins.length : null;
  const trainingDayKeys=[...new Set(sessions.map(s=>localDayForTimestamp(s.completedAt,timeZone)))];
  return {start,today,workouts:sessions.length,activeSeconds:sessions.reduce((sum,s)=>sum+s.activeSeconds,0),
    trainingDays:trainingDayKeys.length,trainingDayKeys,
    weeklyGoal:Number.isInteger(state.days) && state.days>=1 && state.days<=7 ? state.days : null,
    checkins:checkins.length,happiness:mean('score'),energy:mean('energy')};
}
