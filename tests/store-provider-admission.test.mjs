import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('store discovery bounds every provider body and never uses unbounded response JSON parsing',async()=>{
  const source=await readFile('app/api/grocery/stores/route.ts','utf8');
  assert.doesNotMatch(source,/response\.json\(|reverseResponse\.json\(/);
  assert.match(source,/readBoundedText\(response,512\*1024,8000\)/);
  assert.match(source,/readBoundedText\(response,2\*1024\*1024,18000\)/);
  assert.match(source,/readBoundedText\(reverseResponse,256\*1024,8000\)/);
  assert.match(source,/qualifiedJson\(/);
});

test('store discovery provider failures and invalid input remain explicitly private and non-cacheable',async()=>{
  const source=await readFile('app/api/grocery/stores/route.ts','utf8');
  assert.match(source,/const PRIVATE_NO_STORE=\{"cache-control":"private, no-store"\}/);
  assert.match(source,/A valid location is required[\s\S]*headers:PRIVATE_NO_STORE/);
  assert.match(source,/live map services did not respond[\s\S]*headers:PRIVATE_NO_STORE/);
  assert.match(source,/Nearby stores could not be loaded right now[\s\S]*headers:PRIVATE_NO_STORE/);
});
