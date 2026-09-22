export function localDayForTimestamp(date, timeZone) {
  const timestamp=new Date(date);
  if (!Number.isFinite(timestamp.getTime())) throw new TypeError('A valid timestamp is required.');
  let parts;
  try {parts=new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(timestamp);}
  catch {throw new TypeError('A valid IANA time zone is required.');}
  const get=type=>parts.find(part=>part.type===type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function localWeekStart(date, timeZone) {
  const civil=new Date(`${localDayForTimestamp(date,timeZone)}T12:00:00Z`);
  civil.setUTCDate(civil.getUTCDate()-((civil.getUTCDay()+6)%7));
  return civil.toISOString().slice(0,10);
}
