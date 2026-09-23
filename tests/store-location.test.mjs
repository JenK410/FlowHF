import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLocationCoordinate,validateProviderCoordinate} from '../lib/store-location.mjs';

test('missing and blank coordinates never coerce to the Gulf of Guinea',()=>{
  for(const value of [null,undefined,'','   ','NaN','Infinity']){
    assert.throws(()=>parseLocationCoordinate(value,'latitude'));
    assert.throws(()=>parseLocationCoordinate(value,'longitude'));
  }
});

test('explicit zero and valid boundary coordinates remain valid',()=>{
  assert.equal(parseLocationCoordinate('0','latitude'),0);
  assert.equal(parseLocationCoordinate(' 0 ','longitude'),0);
  assert.equal(parseLocationCoordinate('90','latitude'),90);
  assert.equal(parseLocationCoordinate('-180','longitude'),-180);
});

test('out-of-range coordinates and malformed provider locations fail closed',()=>{
  assert.throws(()=>parseLocationCoordinate('90.1','latitude'));
  assert.throws(()=>parseLocationCoordinate('-180.1','longitude'));
  assert.equal(validateProviderCoordinate(35,'latitude'),true);
  assert.equal(validateProviderCoordinate(-95,'longitude'),true);
  for(const value of [null,undefined,'0',NaN,Infinity,91]) assert.equal(validateProviderCoordinate(value,'latitude'),false);
  assert.equal(validateProviderCoordinate(181,'longitude'),false);
});
