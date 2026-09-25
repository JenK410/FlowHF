const EARTH_RADIUS_METERS=6371008.8;
const SPEED_LIMITS=Object.freeze({Walk:3.5,Jog:6,Run:12,'Bike ride':35});

const finite=value=>typeof value==='number'&&Number.isFinite(value);
export function validGpsPoint(point){
 return Boolean(point&&finite(point.lat)&&point.lat>=-90&&point.lat<=90&&finite(point.lng)&&point.lng>=-180&&point.lng<=180&&finite(point.time)&&point.time>0&&finite(point.accuracy)&&point.accuracy>=0&&point.accuracy<=60);
}
export function metersBetween(a,b){
 if(!validGpsPoint({...a,time:1,accuracy:0})||!validGpsPoint({...b,time:1,accuracy:0}))return NaN;
 const rad=value=>value*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
 const haversine=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
 return EARTH_RADIUS_METERS*2*Math.atan2(Math.sqrt(haversine),Math.sqrt(Math.max(0,1-haversine)));
}
export function evaluateGpsSample(previous,sample,activity){
 if(!validGpsPoint(sample))return{accepted:false,reason:'invalid',distanceMeters:0,speedMps:0,segmentStart:false};
 if(!previous)return{accepted:true,reason:'start',distanceMeters:0,speedMps:0,segmentStart:true};
 if(!validGpsPoint(previous)||sample.time<=previous.time)return{accepted:false,reason:'timestamp',distanceMeters:0,speedMps:0,segmentStart:false};
 const elapsedSeconds=(sample.time-previous.time)/1000;
 if(elapsedSeconds>120)return{accepted:true,reason:'gap',distanceMeters:0,speedMps:0,segmentStart:true};
 const distanceMeters=metersBetween(previous,sample);
 const speedMps=distanceMeters/elapsedSeconds;
 const movementThreshold=Math.max(3,Math.min(30,(previous.accuracy+sample.accuracy)/2));
 if(distanceMeters<movementThreshold)return{accepted:false,reason:'jitter',distanceMeters:0,speedMps:0,segmentStart:false};
 if(distanceMeters>300||speedMps>(SPEED_LIMITS[activity]??SPEED_LIMITS.Run))return{accepted:false,reason:'jump',distanceMeters:0,speedMps:0,segmentStart:false};
 return{accepted:true,reason:'movement',distanceMeters,speedMps,segmentStart:false};
}
export const metersToDistance=(meters,unit)=>unit==='mi'?meters/1609.344:meters/1000;
export const metersPerSecondToSpeed=(value,unit)=>value*(unit==='mi'?2.2369362920544:3.6);
export function formatPace(seconds,distanceMeters,unit){
 const distance=metersToDistance(distanceMeters,unit);
 if(!finite(seconds)||seconds<=0||!finite(distance)||distance<=0)return'--:--';
 const rounded=Math.round(seconds/distance);
 const minutes=Math.floor(rounded/60),remainder=rounded%60;
 return`${minutes}:${String(remainder).padStart(2,'0')}`;
}
export function elapsedActiveSeconds(accumulatedMs,startedAtMs,nowMs,running){
 const total=Math.max(0,finite(accumulatedMs)?accumulatedMs:0)+(running&&finite(startedAtMs)&&finite(nowMs)?Math.max(0,nowMs-startedAtMs):0);
 return total/1000;
}
