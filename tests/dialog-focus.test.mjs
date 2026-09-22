import test from 'node:test';
import assert from 'node:assert/strict';
import { containDialog } from '../lib/dialog-focus.mjs';

function fixture() {
  const listeners = new Map();
  const doc = { body: {style: {overflow:'auto'}, children:[]}, activeElement:null,
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type) => listeners.delete(type) };
  const controls = ['Resume later','End without completing','Keep working out'].map(name => ({ name, hidden:false,
    getClientRects: () => [1], focus() {doc.activeElement=this;} }));
  const background = { inert:false };
  const previouslyInert = { inert:true };
  const dialog = {ownerDocument:doc, parentElement:doc.body,
    querySelectorAll:()=>controls, contains: element => controls.includes(element) || element===dialog,
    focus(){doc.activeElement=this;} };
  doc.body.children=[background, previouslyInert, dialog];
  const trigger = {isConnected:true, focus(){doc.activeElement=this;}};
  let dismissed=0;
  const cleanup=containDialog(dialog, trigger, ()=>dismissed++);
  const key = (name, shiftKey=false) => {
    const event={key:name,shiftKey,prevented:false,preventDefault(){this.prevented=true;}};
    listeners.get('keydown')(event); return event;
  };
  return {doc, controls,background,previouslyInert,trigger,cleanup,key,listeners,dismissed:()=>dismissed};
}
test('modal enters focus, suppresses background, and wraps in both directions',()=>{
  const f=fixture();
  assert.equal(f.doc.activeElement,f.controls[0]);
  assert.equal(f.background.inert,true);
  f.controls.at(-1).focus();
  assert.equal(f.key('Tab').prevented,true);
  assert.equal(f.doc.activeElement,f.controls[0]);
  f.key('Tab',true);
  assert.equal(f.doc.activeElement,f.controls.at(-1));
  f.cleanup();
});
test('Escape requests dismissal without feature mutations; cleanup restores original state',()=>{
  const f=fixture();
  assert.equal(f.key('Escape').prevented,true);
  assert.equal(f.dismissed(),1);
  f.cleanup();
  assert.equal(f.doc.activeElement,f.trigger);
  assert.equal(f.background.inert,false);
  assert.equal(f.previouslyInert.inert,true);
  assert.equal(f.doc.body.style.overflow,'auto');
  assert.equal(f.listeners.size,0);
});
test('programmatic background focus is returned to the modal',()=>{
  const f=fixture();
  f.listeners.get('focusin')({target:f.background});
  assert.equal(f.doc.activeElement,f.controls[0]);
  f.cleanup();
});
test('empty dialog retains focus and contains both Tab directions',()=>{
 const f=fixture();f.controls.splice(0);f.listeners.get('focusin')({target:f.background});
 assert.equal(f.doc.activeElement.name,undefined);assert.equal(f.key('Tab').prevented,true);assert.equal(f.key('Tab',true).prevented,true);
 f.cleanup();assert.equal(f.doc.activeElement,f.trigger);
});
test('removed invoking control is not refocused and prior inert background remains inert',()=>{
 const f=fixture();f.trigger.isConnected=false;f.cleanup();assert.notEqual(f.doc.activeElement,f.trigger);
 assert.equal(f.previouslyInert.inert,true);assert.equal(f.background.inert,false);assert.equal(f.listeners.size,0);
});
