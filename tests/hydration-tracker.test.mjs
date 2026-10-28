import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateHydrationTarget,hydrationNeedsClinicianTarget,millilitersFrom,projectHydrationDay,validateHydrationEntry} from '../lib/hydration-tracker.mjs';
import {persistedAccountState} from '../lib/account-state.mjs';

test('Flow estimate uses beverage reference plus bounded explicit activity and climate adjustments',()=>{
  assert.equal(calculateHydrationTarget({sex:'Woman'}).milliliters,2200);
  assert.equal(calculateHydrationTarget({sex:'Man',exerciseMinutes:60,climate:'hot'}).milliliters,3850);
  assert.equal(calculateHydrationTarget({sex:'Prefer not to say'}).milliliters,2600);
});
test('clinician target is preserved exactly and converted from ounces',()=>{
  const result=calculateHydrationTarget({clinicianTarget:80,clinicianUnit:'oz',medicalNotes:'kidney disease'});
  assert.equal(result.source,'clinician');assert.equal(result.milliliters,Math.round(millilitersFrom(80,'oz')));
});
test('conditions with individualized fluid needs disable the generic calculator',()=>{
  for(const note of ['renal restriction','heart failure','Bartter syndrome','history of hyponatremia'])assert.equal(hydrationNeedsClinicianTarget(note),true);
  assert.equal(calculateHydrationTarget({medicalNotes:'fluid restriction'}).milliliters,null);
});
test('entries reject zero negative future and implausibly large drinks',()=>{
  const now=Date.parse('2026-10-28T12:00:00Z');
  for(const entry of [{id:'a',date:'2026-10-28T10:00:00Z',milliliters:0},{id:'b',date:'2026-10-28T10:00:00Z',milliliters:-1},{id:'c',date:'2026-10-28T10:00:00Z',milliliters:2001},{id:'d',date:'2026-10-29T10:00:00Z',milliliters:250}])assert.throws(()=>validateHydrationEntry(entry,now));
});
test('daily projection includes only the selected local day and never exceeds 100 percent',()=>{
  const entries=[{id:'a',date:'2026-10-28T10:00:00Z',localDay:'2026-10-28',milliliters:1500},{id:'b',date:'2026-10-28T11:00:00Z',localDay:'2026-10-28',milliliters:1000},{id:'c',date:'2026-10-27T11:00:00Z',localDay:'2026-10-27',milliliters:500}];
  const result=projectHydrationDay(entries,2200,'2026-10-28',Date.parse('2026-10-28T12:00:00Z'));assert.equal(result.consumed,2500);assert.equal(result.percent,100);assert.equal(result.remaining,0);
});
test('account persistence keeps hydration target and entries isolated inside the owner state',()=>{
  const hydrationTarget={milliliters:2200,source:'flow-estimate',exerciseMinutes:0,climate:'typical',updatedAt:'2026-10-28T10:00:00Z'},hydrationEntries=[{id:'water-a',date:'2026-10-28T10:00:00Z',localDay:'2026-10-28',timeZone:'America/Chicago',milliliters:237}];
  const saved=persistedAccountState({hydrationTarget,hydrationEntries,checkins:[],workoutSessions:[]},{userId:'QA-A'});
  assert.deepEqual(saved.hydrationTarget,hydrationTarget);assert.deepEqual(saved.hydrationEntries,hydrationEntries);assert.equal(saved.profileId,'QA-A');
});
