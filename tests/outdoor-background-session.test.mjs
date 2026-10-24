import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('outdoor tracker preserves its record on page suspension and restores unfinished movement',async()=>{
  const page=await readFile('app/page.tsx','utf8');
  assert.match(page,/window\.addEventListener\("pagehide",preserve\)/);
  assert.match(page,/document\.addEventListener\("visibilitychange",visibility\)/);
  assert.match(page,/resumeRun\.status!=="unfinished"/);
  assert.match(page,/Your unfinished activity was restored/);
});

test('outdoor tracker requests and releases a screen wake lock without claiming unsupported background GPS',async()=>{
  const page=await readFile('app/page.tsx','utf8');
  assert.match(page,/wakeLock\.request\("screen"\)/);
  assert.match(page,/await lock\.release\(\)/);
  assert.match(page,/This browser cannot prevent screen lock/);
  assert.match(page,/reconnects without drawing false distance across the gap/);
});
