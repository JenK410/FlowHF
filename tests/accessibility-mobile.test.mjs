import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import postcss from 'postcss';
import {numericErrorAttributes} from '../lib/accessibility-state.mjs';
import {validateWeight,CUSTOM_MACRO_BOUNDS} from '../lib/plan-safety.mjs';
const page=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
const css=await readFile(new URL('../app/globals.css',import.meta.url),'utf8');
const source=ts.createSourceFile('page.tsx',page,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const fn=name=>source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);
function nodes(root,predicate) {const result=[];function visit(n){if(predicate(n))result.push(n);ts.forEachChild(n,visit);}visit(root);return result;}
const opening=n=>ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n);
const attrs=n=>Object.fromEntries(n.attributes.properties.filter(ts.isJsxAttribute).map(a=>[a.name.getText(source),a.initializer]));
const text=n=>n?.getText(source);
const str=n=>n&&ts.isStringLiteral(n)?n.text:null;
function hasParentLabel(n) {for(let p=n.parent;p;p=p.parent)if(ts.isJsxElement(p)&&p.openingElement.tagName.getText(source)==='label')return true;return false;}
function compile(body,name,bindings={}) {
 const js=ts.transpileModule(body,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};new Function('React','exports',...Object.keys(bindings),js)(React,exports,...Object.values(bindings));return exports[name];
}
const rules=postcss.parse(css);
function matchingRules(selector){const result=[];rules.walkRules(rule=>{if(rule.selector.split(',').some(x=>x.trim()===selector))result.push(rule);});return result;}
function hasRule(selector,property,value,media) {return matchingRules(selector).some(rule=>rule.nodes.some(n=>n.type==='decl'&&n.prop===property&&n.value===value)&&(!media||rule.parent.type==='atrule'&&rule.parent.params===media));}

test('053 source: narrow Home CTA is static single-column grid with wrapping and bounded button width',()=>{
 assert.ok(hasRule('.home .today-start-actions','grid-template-columns','minmax(0,1fr)','(max-width:620px)'));
 for(const [p,v] of [['position','static'],['width','100%'],['min-width','0'],['max-width','100%'],['white-space','normal'],['margin','0']])assert.ok(hasRule('.home .today-start-actions>button',p,v,'(max-width:620px)'));
 assert.ok(hasRule('.home .today-card','flex-direction','column','(max-width:620px)'));
 assert.ok(hasRule('.home .today-start-actions>.primary>span','float','none','(max-width:620px)'));
});
test('053 install dependency source: targeted containers use containing width, not100vw, and internal install scrolling',()=>{
 for(const selector of ['.recipe-detail-page','.install-help'])for(const rule of matchingRules(selector))for(const decl of rule.nodes.filter(n=>n.type==='decl'&&['width','max-width'].includes(n.prop)))assert.doesNotMatch(decl.value,/100vw/);
 assert.ok(hasRule('.install-help','width','min(100%,460px)'));assert.ok(hasRule('.install-help','overflow-y','auto'));
 assert.ok(hasRule('.install-help','max-height','calc(100dvh - 2rem)'));
 assert.match(page,/return containDialog\(installDialogRef.current,installOpenerRef.current,\(\)=>setShowInstallHelp\(false\)\)/);
 assert.match(page,/className="account-modal install-help"\s+ref=\{installDialogRef\}\s+tabIndex=\{-1\}/);
});
test('054 source: final nav typography covers entire existing mobile/tablet breakpoint and preserves hit area',()=>{
 const final=matchingRules('.mobile-nav button').at(-1);assert.equal(final.parent.params,'(max-width:900px)');
 assert.ok(final.nodes.some(d=>d.prop==='font-size'&&d.value==='0.8125rem'));assert.ok(final.nodes.some(d=>d.prop==='min-height'&&d.value==='44px'));
 assert.ok(hasRule('.composer-head button','min-height','44px'));assert.ok(hasRule('.composer-head button','min-width','44px'));
});
test('055–058 source: scoped critical text corrections preserve larger values and unrelated typography',()=>{
 const bounded=css.slice(css.indexOf('/* V109-053–068:'));
 for(const fragment of ['.meals-page .meal-list :is(span,small)','.day-navigation :is(button,b)','.recipe-detail-page :is(','.progress-page :is(','.profile-page :is(','.account-modal :is(','.live :is('])assert.ok(bounded.includes(fragment));
 assert.match(bounded,/font-size:var\(--type-control\)/);assert.ok(hasRule('.progress-page .bars b','font-size','1rem'));
 assert.ok(hasRule('.meals-page .meal-list>div>b','font-size','1rem'));assert.doesNotMatch(bounded,/(?:^|\n)(?:body|html|\*)\s*\{/);
 assert.ok(hasRule('.day-navigation button','font-size','var(--type-control)','(max-width:720px)'));
});
test('059/060 source: decorative Home glyphs noninteractive, legitimate named actions retained',()=>{
 const home=fn('Home'),homeText=home.getText(source);
 assert.doesNotMatch(homeText,/tabIndex\s*=|<button[^>]*className="bell"/);
 assert.match(homeText,/<span className="bell" aria-hidden="true">/);
 assert.doesNotMatch(homeText,/<(?:button|a)[^>]*>\s*[+＋]\s*<\//);
 const buttons=nodes(home,n=>ts.isJsxElement(n)&&n.openingElement.tagName.getText(source)==='button');
 assert.ok(buttons.length>=5);for(const button of buttons){assert.ok(button.children.some(c=>ts.isJsxText(c)&&c.text.trim()||ts.isJsxExpression(c)&&c.expression||ts.isJsxElement(c)));assert.ok(attrs(button.openingElement).onClick);}
 assert.match(homeText,/Start workout/);assert.match(homeText,/Build my own/);
 // The separate install '+' is a legitimate named action, not decorative.
 assert.match(page,/aria-label="Install FlowHF app"/);
});
test('061 source-expression behavior: mobile/desktop current state uses screen and clears inactive destinations',()=>{
 const navButtons=nodes(fn('FlowFitness'),n=>opening(n)&&n.tagName.getText(source)==='button'&&attrs(n)['aria-current']);assert.equal(navButtons.length,2);
 for(const button of navButtons){const expression=attrs(button)['aria-current'].expression.getText(source),evaluate=new Function('screen','n',`return (${expression});`);
  for(const screen of ['home','builder','progress','profile'])for(const id of ['home','builder','progress','profile'])assert.equal(evaluate(screen,{id}),screen===id?'page':undefined);
  assert.ok(text(attrs(button).className).includes('screen === n.id'));
 }
});
test('062 source: every actual onboarding textarea/text input has a nonplaceholder accessible name',()=>{
 const builder=fn('Builder'),labels=nodes(builder,n=>opening(n)&&n.tagName.getText(source)==='label').map(n=>str(attrs(n).htmlFor)).filter(Boolean);
 const fields=nodes(builder,n=>opening(n)&&(['textarea'].includes(n.tagName.getText(source))||n.tagName.getText(source)==='input'&&[null,'text','search'].includes(str(attrs(n).type))));
 assert.ok(fields.length>=10);for(const field of fields){const a=attrs(field),id=str(a.id);assert.ok(a['aria-label']||a['aria-labelledby']||id&&labels.includes(id)||hasParentLabel(field),`Unnamed: ${field.getText(source).slice(0,150)}`);}
 for(const id of ['onboarding-goal','onboarding-meaningful-change','onboarding-movement-limitations','onboarding-extra-likes','onboarding-extra-avoids','onboarding-meal-ideas','onboarding-custom-food-rule','onboarding-food-allergies','onboarding-health-guidance'])assert.ok(labels.includes(id));
});
test('063 isolated actual JSX renderer: progress min/max/current and visible step label track step',()=>{
 const progress=nodes(fn('Builder'),n=>ts.isJsxElement(n)&&str(attrs(n.openingElement).role)==='progressbar')[0];
 const render=compile(`export function Progress({step}:any){return (${progress.getText(source)});}`,'Progress');
 for(const step of [1,7,20]){const html=renderToStaticMarkup(React.createElement(render,{step}));assert.match(html,/aria-valuemin="1"/);assert.match(html,/aria-valuemax="20"/);assert.ok(html.includes(`aria-valuenow="${step}"`));assert.ok(html.includes(`aria-valuetext="Step ${step} of 20"`));}
 assert.ok(fn('Builder').getText(source).includes('eyebrow={`STEP ${step} OF 20`}'));
});
test('064 isolated native select renderer: named height unit exposes actual selected value; slider labels retained',()=>{
 const select=nodes(fn('Builder'),n=>ts.isJsxElement(n)&&n.openingElement.tagName.getText(source)==='select'&&str(attrs(n.openingElement)['aria-label'])==='Height unit')[0];
 const render=compile(`export function Unit({unit}:any){const mealDraft={heightUnit:unit};const updateMeal=()=>{};return (${select.getText(source)});}`,'Unit');
 for(const unit of ['cm','in']){const html=renderToStaticMarkup(React.createElement(render,{unit}));assert.match(html,/aria-label="Height unit"/);assert.ok(html.includes(`<option value="${unit}" selected="">`));}
 for(const id of ['body-happiness-score','energy-score']){assert.ok(page.includes(`htmlFor="${id}"`));assert.ok(page.includes(`id="${id}"`));}
});
test('065 executable error presentation follows existing validation and clears stale field association',()=>{
 for(const [value,unit] of [[-2,'kg'],[400,'kg'],[100,undefined]]){const error=validateWeight(value,unit).message;const attrs=numericErrorAttributes(error,'current-error');assert.equal(attrs['aria-invalid'],true);assert.equal(attrs['aria-describedby'],'current-error');}
 const corrected=numericErrorAttributes(validateWeight(80,'kg').message,'current-error');assert.equal(corrected['aria-invalid'],false);assert.equal(corrected['aria-describedby'],undefined);
 assert.equal(numericErrorAttributes('Enter protein','protein-error')['aria-describedby'],'protein-error');assert.equal(numericErrorAttributes(null,'carbs-error')['aria-describedby'],undefined);
});
test('065 source-expression behavior: macro error derives existing bounds, zero carbs is represented, IDs cannot cross fields',()=>{
 const builder=fn('Builder'),declaration=nodes(builder,n=>ts.isVariableDeclaration(n)&&n.name.getText(source)==='macroFieldError')[0];
 const error=compile(`export const MacroError=${declaration.initializer.getText(source)};`,'MacroError',{CUSTOM_MACRO_BOUNDS});
 for(const key of ['protein','carbs','fat']){assert.ok(error(key,undefined));assert.ok(error(key,-1));assert.equal(error(key,CUSTOM_MACRO_BOUNDS[key].min),null);assert.ok(error(key,CUSTOM_MACRO_BOUNDS[key].max+1));}
 for(const key of ['protein','carbs','fat']){assert.ok(builder.getText(source).includes(`numericErrorAttributes(${key}FieldError,'onboarding-${key}-error')`));assert.ok(builder.getText(source).includes(`id="onboarding-${key}-error"`));}
 assert.match(builder.getText(source),/value=\{mealDraft.customCarbs \?\? ""\}/);
});
test('066 isolated actual Choice: keyboard-native button activation and visual/semantic state stay synchronized',()=>{
 const Choice=compile(`export ${fn('Choice').getText(source)}`,'Choice');let value='First';const make=()=>Choice({title:'QA choice',options:['First','Second'],value,set:next=>value=next});
 let element=make(),buttons=element.props.children[1];assert.equal(buttons[0].props['aria-pressed'],true);assert.equal(buttons[1].props['aria-pressed'],false);assert.equal(buttons[1].props.type,'button');
 buttons[1].props.onClick();element=make();buttons=element.props.children[1];assert.equal(value,'Second');assert.equal(buttons[1].props['aria-pressed'],true);assert.equal(buttons[1].props.className,'selected');assert.equal(buttons[0].props['aria-pressed'],false);assert.equal(buttons[0].props.className,'');
 // Native buttons provide keyboard activation; real key events remain browser acceptance.
});
test('066 source: all visual selected onboarding chips expose programmatic state',()=>{
 for(const button of nodes(fn('Builder'),n=>opening(n)&&n.tagName.getText(source)==='button')){const a=attrs(button);if(text(a.className)?.includes('selected'))assert.ok(a['aria-pressed'],`Visual-only chip: ${button.getText(source).slice(0,150)}`);}
 assert.match(page,/className=\{selected \? "selected" : ""\}\s+aria-pressed=\{selected\}/);
});
test('067 source: every instruction repeat has meaningful text/name, icon cue references current exercise',()=>{
 const live=fn('Live'),buttons=nodes(live,n=>ts.isJsxElement(n)&&n.openingElement.tagName.getText(source)==='button');
 const repeating=buttons.filter(n=>text(attrs(n.openingElement).onClick)?.includes('say(')&&text(attrs(n.openingElement).onClick)?.includes('ex.cue'));assert.equal(repeating.length,2);
 for(const button of repeating)assert.ok(attrs(button.openingElement)['aria-label']||button.children.some(n=>ts.isJsxText(n)&&n.text.includes('Repeat full instructions')));
 assert.ok(live.getText(source).includes('aria-label={`Repeat instructions for ${ex.name}`}'));assert.match(live.getText(source),/voice \? "Mute voice announcements" : "Enable voice announcements"/);
});
test('068 source: exit modal keeps named dialog, shared containment, close invoker and explicit completion paths unchanged',()=>{
 const live=fn('Live').getText(source);assert.match(live,/return containDialog\(workoutExitDialogRef.current, workoutCloseRef.current, closeExitDialog\)/);
 assert.match(live,/aria-labelledby="workout-exit-title"/);assert.match(live,/aria-describedby="workout-exit-description"/);assert.match(live,/role="dialog"\s+aria-modal="true"/);
 assert.match(live,/ref=\{workoutCloseRef\}/);assert.match(live,/Keep working out/);assert.match(live,/End without completing/);assert.match(live,/Resume later/);
});
