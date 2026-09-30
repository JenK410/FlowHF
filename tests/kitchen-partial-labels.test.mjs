import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeKitchenAnalysis } from '../lib/media-results.mjs';

test('kitchen analysis preserves partial label evidence for confirmation', () => {
  const result = decodeKitchenAnalysis({
    photos: [{
      photoIndex: 1,
      area: 'freezer',
      items: [{
        name: 'Unidentified frozen package',
        confidence: 'low',
        partial: true,
        visibleText: 'CH…EN BR…ST',
        evidence: 'cropped bag behind ice tray',
        location: 'upper-right freezer shelf',
      }],
    }],
    combinedItems: [{
      name: 'Unidentified frozen package',
      confidence: 'low',
      partial: true,
      visibleText: 'CH…EN BR…ST',
      evidence: 'cropped bag behind ice tray',
    }],
    reviewNotes: ['Photo 1: take a closer photo of the upper-right shelf.'],
  });
  assert.equal(result.combinedItems[0].visibleText, 'CH…EN BR…ST');
  assert.equal(result.combinedItems[0].partial, true);
  assert.equal(result.combinedItems[0].confidence, 'low');
});

test('photo preparation and prompt retain label detail without permitting guesses', () => {
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../app/api/kitchen/analyze/route.ts', import.meta.url), 'utf8');
  assert.match(page, /2600 \/ Math\.max\(image\.width, image\.height\)/);
  assert.match(page, /encoded\.length > 1_900_000/);
  assert.match(page, /visible label:/);
  assert.match(route, /Perform THREE passes/);
  assert.match(route, /Preserve exact visible label fragments in visibleText/);
  assert.match(route, /Unidentified frozen package/);
  assert.match(route, /Never infer an item solely from color/);
});
