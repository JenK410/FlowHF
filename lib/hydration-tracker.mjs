const OUNCE_ML=29.5735295625;
const TARGET_MIN=500;
const TARGET_MAX=6000;
const ENTRY_MAX=2000;

export const millilitersFrom=(value,unit)=>unit==='oz'?value*OUNCE_ML:value;
export const hydrationDisplay=(milliliters,unit)=>unit==='oz'?milliliters/OUNCE_ML:milliliters;

export function hydrationNeedsClinicianTarget(notes='') {
  return /\b(fluid restriction|kidney|renal|dialysis|heart failure|hyponatremia|bartter|diuretic)\b/i.test(String(notes));
}

/** @param {{sex?:string,exerciseMinutes?:number,climate?:string,clinicianTarget?:number|string|null,clinicianUnit?:string,medicalNotes?:string}} [options] */
export function calculateHydrationTarget(options={}) {
  const {sex='Prefer not to say',exerciseMinutes=0,climate='typical',clinicianTarget=null,clinicianUnit='ml',medicalNotes=''}=options;
  const minutes=Number(exerciseMinutes);
  if(!Number.isFinite(minutes)||minutes<0||minutes>600)throw new TypeError('Exercise minutes must be between 0 and 600.');
  if(clinicianTarget!==undefined&&clinicianTarget!==null&&clinicianTarget!=='') {
    const exact=millilitersFrom(Number(clinicianTarget),clinicianUnit);
    if(!Number.isFinite(exact)||exact<TARGET_MIN||exact>TARGET_MAX)throw new TypeError('Daily fluid target must be between 500 and 6,000 mL.');
    return {milliliters:Math.round(exact),source:'clinician',needsClinicianTarget:false,exerciseMinutes:minutes,climate};
  }
  const needsClinicianTarget=hydrationNeedsClinicianTarget(medicalNotes);
  if(needsClinicianTarget)return {milliliters:null,source:'clinician-needed',needsClinicianTarget:true,exerciseMinutes:minutes,climate};
  const baseline=sex==='Man'?3000:sex==='Woman'?2200:2600;
  const exerciseAdjustment=Math.min(1000,Math.round(minutes/30)*250);
  const climateAdjustment=climate==='hot'?350:0;
  return {milliliters:Math.min(4500,baseline+exerciseAdjustment+climateAdjustment),source:'flow-estimate',needsClinicianTarget:false,exerciseMinutes:minutes,climate};
}

export function validateHydrationEntry(input,now=Date.now()) {
  const milliliters=Number(input?.milliliters),date=Date.parse(input?.date);
  if(typeof input?.id!=='string'||!input.id.trim()||input.id.length>128)throw new TypeError('Hydration entry needs an identity.');
  if(!Number.isFinite(date)||date>now+60_000)throw new TypeError('Hydration entry needs a valid date.');
  if(!Number.isFinite(milliliters)||milliliters<=0||milliliters>ENTRY_MAX)throw new TypeError('One water entry must be between 1 and 2,000 mL.');
  return {...input,milliliters:Math.round(milliliters)};
}

export function projectHydrationDay(entries=[],targetMilliliters,dayKey,now=Date.now()) {
  const valid=[],review=[];
  for(const entry of Array.isArray(entries)?entries:[]) {
    try {const checked=validateHydrationEntry(entry,now);if(checked.localDay===dayKey)valid.push(checked);}catch{review.push(entry);}
  }
  const consumed=valid.reduce((sum,item)=>sum+item.milliliters,0);
  const target=Number.isFinite(targetMilliliters)&&targetMilliliters>0?targetMilliliters:null;
  return {valid,review,consumed,target,remaining:target?Math.max(0,target-consumed):null,percent:target?Math.min(100,Math.round(consumed/target*100)):null};
}
