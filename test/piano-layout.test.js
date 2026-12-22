import assert from 'node:assert/strict';
import test from 'node:test';
import { PIANO_KEYS, PIANO_WIDTH, pianoKey } from '../src/piano-layout.js';

test('the 88-key rail spans 1.224m from A0 to C8 with 52 white keys', () => {
  const whites = PIANO_KEYS.filter((key) => !key.black);
  assert.equal(PIANO_KEYS.length, 88);
  assert.equal(whites.length, 52);
  assert.equal(whites[0].midi, 21);
  assert.equal(whites.at(-1).midi, 108);
  assert.ok(Math.abs(whites[0].x - whites[0].width / 2 + PIANO_WIDTH / 2) < 1e-12);
  assert.ok(Math.abs(whites.at(-1).x + whites.at(-1).width / 2 - PIANO_WIDTH / 2) < 1e-12);
  assert.ok(pianoKey(61).black);
  assert.ok(pianoKey(61).width < pianoKey(60).width);
  assert.ok(Math.abs(pianoKey(61).x - (pianoKey(62).x + pianoKey(60).x) / 2) < 1e-12);
  assert.ok(PIANO_KEYS.every((key, i) => i === 0 || key.x > PIANO_KEYS[i - 1].x));
});

test('notes outside the rail and non-integer notes have no key', () => {
  for (const note of [20, 109, undefined, NaN, '60', 60.25]) assert.equal(pianoKey(note), null);
});
