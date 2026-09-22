import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('workout decision dialog is labeled and uses shared focus containment',async()=>{
  const page=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
  assert.match(page,/containDialog\(workoutExitDialogRef.current, workoutCloseRef.current/);
  assert.match(page,/aria-describedby="workout-exit-description"/);
  assert.match(page,/id="workout-exit-description"/);
  assert.match(page,/ref=\{workoutCloseRef\}/);
  assert.match(page,/ref=\{workoutExitDialogRef\}/);
  const home=page.slice(page.indexOf('function Home('),page.indexOf('function Home(')+9000);
  assert.match(home,/<span className="bell" aria-hidden="true">/);
  assert.doesNotMatch(home,/<button className="bell"|tabIndex=\{0\}/);
});
test('shared readable typography and mobile CTA layout replace fixed overlap geometry',async()=>{
  const css=await readFile(new URL('../app/globals.css',import.meta.url),'utf8');
  const batch=css.slice(css.indexOf('/* Batch 9B:'));
  assert.match(batch,/--type-status: 0.8125rem/);
  assert.match(batch,/\.mobile-nav button \{\s+font-size: 0.75rem/);
  assert.match(batch,/\.today-card \.orb \{\s+position: relative; inset: auto; transform: none/);
  assert.match(batch,/\.today-card \.primary \{ margin-top: 0; min-width: 0/);
  assert.match(batch,/padding-bottom: calc\(var\(--mobile-nav-height\) \+ 36px/);
  assert.match(batch,/max-height: calc\(100dvh - 40px\)/);
});
