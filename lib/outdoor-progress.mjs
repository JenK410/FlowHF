import {localDayForTimestamp,localWeekStart} from './user-calendar.mjs';

const ACTIVITIES=new Set(['Run','Jog','Walk','Bike ride']);
const MAX_SPEED={Run:12,Jog:6,Walk:3.5,'Bike ride':35};

export function verifiedRouteSeconds(route=[]) {
  let seconds=0;
  for(let index=1;index<route.length;index++)if(!route[index].segmentStart){const delta=(route[index].time-route[index-1].time)/1000;if(Number.isFinite(delta)&&delta>0&&delta<=120)seconds+=delta;}
  return seconds;
}

export function validateOutdoorRecord(record,now=Date.now()) {
  if(!record || typeof record.id!=='string' || !record.id.trim() || record.id.length>128) throw new TypeError('Outdoor activity needs a valid identity.');
  if(typeof record.date!=='string' || !Number.isFinite(Date.parse(record.date)) || Date.parse(record.date)>now+60_000) throw new TypeError('Outdoor activity needs a valid date.');
  if(!ACTIVITIES.has(record.activity)) throw new TypeError('Choose a supported outdoor activity.');
  const status=record.status===undefined?'completed':record.status;
  if(!['completed','unfinished'].includes(status)) throw new TypeError('Outdoor activity needs a valid status.');
  if(!Number.isFinite(record.durationSeconds) || record.durationSeconds<=0 || record.durationSeconds>7*24*3600) throw new TypeError('Outdoor activity duration is invalid.');
  if(!Number.isFinite(record.distanceMeters) || record.distanceMeters<=0 || record.distanceMeters>2_000_000) throw new TypeError('Outdoor activity distance is invalid.');
  if(!Array.isArray(record.route) || record.route.length<2) throw new TypeError('Outdoor activity needs verified GPS movement.');
  for(const point of record.route) {
    if(!point || !Number.isFinite(point.lat) || point.lat< -90 || point.lat>90 || !Number.isFinite(point.lng) || point.lng< -180 || point.lng>180 || !Number.isFinite(point.time) || !Number.isFinite(point.accuracy) || point.accuracy<0 || point.accuracy>60) throw new TypeError('Outdoor activity contains an invalid GPS sample.');
  }
  const calculated=record.distanceMeters/record.durationSeconds;
  if(calculated>MAX_SPEED[record.activity]) throw new TypeError('Outdoor activity speed exceeds its supported measurement range.');
  if(!Number.isFinite(record.averageSpeedMps) || record.averageSpeedMps<0 || Math.abs(record.averageSpeedMps-calculated)>Math.max(.05,calculated*.02)) throw new TypeError('Outdoor activity speed does not match its distance and active time.');
  return {...record,status,averageSpeedMps:calculated};
}

export function upsertOutdoorRecord(records,record,now=Date.now()) {
  const valid=validateOutdoorRecord(record,now),list=Array.isArray(records)?records:[];
  const index=list.findIndex(item=>item?.id===valid.id);
  if(index<0)return[...list,valid];
  const previous=validateOutdoorRecord(list[index],now);
  if(previous.status==='completed' && valid.status!=='completed')return list;
  if(valid.durationSeconds+1e-6<previous.durationSeconds || valid.distanceMeters+1e-6<previous.distanceMeters) throw new TypeError('A saved outdoor activity cannot move backward.');
  const next=[...list];next[index]=valid;return next;
}

export function projectOutdoorProgress(records=[],now=Date.now(),timeZone='UTC') {
  const valid=[],review=[],byId=new Map();
  for(const record of Array.isArray(records)?records:[]) {
    try {
      const checked=validateOutdoorRecord(record,now),prior=byId.get(checked.id);
      if(!prior || checked.durationSeconds>prior.durationSeconds || (checked.status==='completed'&&prior.status!=='completed'))byId.set(checked.id,checked);
    } catch {review.push(record);}
  }
  valid.push(...byId.values());valid.sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  const start=localWeekStart(now,timeZone),week=valid.filter(item=>localDayForTimestamp(item.date,timeZone)>=start);
  const trainingDayKeys=[...new Set(valid.map(item=>localDayForTimestamp(item.date,timeZone)))],weekTrainingDayKeys=[...new Set(week.map(item=>localDayForTimestamp(item.date,timeZone)))];
  return {
    valid,review,
    activities:valid.length,
    completed:valid.filter(item=>item.status==='completed').length,
    unfinished:valid.filter(item=>item.status==='unfinished').length,
    activeSeconds:valid.reduce((sum,item)=>sum+item.durationSeconds,0),
    distanceMeters:valid.reduce((sum,item)=>sum+item.distanceMeters,0),
    weekActivities:week.length,
    weekActiveSeconds:week.reduce((sum,item)=>sum+item.durationSeconds,0),
    weekDistanceMeters:week.reduce((sum,item)=>sum+item.distanceMeters,0),
    trainingDays:trainingDayKeys.length,trainingDayKeys,
    weekTrainingDays:weekTrainingDayKeys.length,weekTrainingDayKeys,
  };
}
