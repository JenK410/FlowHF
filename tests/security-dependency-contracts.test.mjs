import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const manifest=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
const lock=JSON.parse(await readFile(new URL('../package-lock.json',import.meta.url),'utf8'));
function atLeast(actual,minimum) {
  assert.match(actual,/^\d+\.\d+\.\d+$/,'security targets must be stable releases');
  const a=actual.split('.').map(Number), b=minimum.split('.').map(Number);
  for(let i=0;i<3;i++) if(a[i]!==b[i]) return a[i]>b[i];
  return true;
}

test('React, React DOM and RSC are aligned to the patched stable release in manifest and lock',()=>{
  const versions=[manifest.dependencies.react,manifest.dependencies['react-dom'],manifest.devDependencies['react-server-dom-webpack']];
  assert.equal(new Set(versions).size,1);
  assert.ok(atLeast(versions[0],'19.2.8'));
  for(const name of ['react','react-dom','react-server-dom-webpack']) assert.equal(lock.packages[`node_modules/${name}`].version,versions[0]);
});
test('Cloudflare and Vinext tooling stay on the reviewed patched compatible set',()=>{
  assert.match(manifest.devDependencies.vite,/^8\./);
  assert.ok(atLeast(manifest.devDependencies.vite,'8.0.16'));
  assert.equal(lock.packages['node_modules/vite'].version,manifest.devDependencies.vite);
  assert.equal(manifest.devDependencies.vinext,'1.0.0-beta.11');
  assert.equal(manifest.devDependencies['@cloudflare/vite-plugin'],'1.57.1');
  assert.equal(manifest.devDependencies.wrangler,'4.136.1');
  assert.equal(manifest.devDependencies['@cloudflare/workers-types'],'5.20260922.1');
  assert.equal(manifest.devDependencies['@vitejs/plugin-rsc'],'0.5.35');
  assert.equal(manifest.devDependencies.miniflare,'5.20260921.0-alpha');
  assert.equal(manifest.devDependencies['drizzle-kit'],'0.31.11');
  assert.equal(manifest.overrides,undefined);
});
test('all approved transitive copies meet patched floors without hiding the explicitly deferred old esbuild branches',()=>{
  const floors={'@babel/core':'7.29.6','baseline-browser-mapping':'2.11.0','browserslist':'4.28.7','fast-uri':'3.1.6','fflate':'0.7.5','js-yaml':'4.3.2','nanoid':'3.3.18','postcss':'8.5.23'};
  for(const [name,floor] of Object.entries(floors)) {
    const copies=Object.entries(lock.packages).filter(([key])=>key.endsWith(`node_modules/${name}`));
    assert.ok(copies.length,name);
    for(const [key,value] of copies) assert.ok(atLeast(value.version,floor),`${key} below ${floor}`);
  }
  for(const [key,value] of Object.entries(lock.packages).filter(([key])=>key.endsWith('node_modules/brace-expansion'))) {
    const floor=value.version.startsWith('1.')?'1.1.18':'5.0.9';
    assert.ok(atLeast(value.version,floor),key);
  }
  assert.ok(atLeast(lock.packages['node_modules/esbuild'].version,'0.28.1'));
  // Deferred risks remain visible; a blanket major override must not erase them.
  assert.equal(lock.packages['node_modules/@esbuild-kit/core-utils/node_modules/esbuild'].version,'0.18.20');
  assert.ok(atLeast(lock.packages['node_modules/wrangler/node_modules/esbuild'].version,'0.28.1'));
  assert.ok(atLeast(lock.packages['node_modules/ws'].version,'8.21.0'));
  assert.ok(atLeast(lock.packages['node_modules/undici'].version,'7.29.0'));
  assert.ok(atLeast(lock.packages['node_modules/sharp'].version,'0.35.4'));
  assert.equal(lock.packages['node_modules/image-size'],undefined);
});
