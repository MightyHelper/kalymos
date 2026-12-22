import assert from 'node:assert/strict';
import test from 'node:test';
import { fallingBarBounds, fallingCueNotes, STRIKE_HEIGHT } from '../src/falling-notes.js';
import { PracticeEngine } from '../src/practice-engine.js';

const first = { beat: 0, duration: 1, notes: [{ midi: 64, hand: 'right' }] };
const repeat = { ...first, beat: 1 };
const piece = { bpm: 60, events: [first, repeat] };

test('consecutive notes on the same key have a gap without moving their leading edges', () => {
  const earlier = fallingBarBounds(first, 0);
  const later = fallingBarBounds(repeat, 0);
  assert.equal(earlier.bottom, STRIKE_HEIGHT);
  assert.equal(later.bottom, STRIKE_HEIGHT + 0.083);
  assert.ok(Math.abs(later.bottom - earlier.top - 0.012) < 1e-12);
});

test('short notes retain most of their length instead of being swallowed by the gap', () => {
  const bounds = fallingBarBounds({ ...first, duration: 0.125 }, 0);
  assert.equal(bounds.bottom, STRIKE_HEIGHT);
  assert.ok(Math.abs(bounds.top - bounds.bottom - 0.125 * 0.083 * 0.75) < 1e-12);
});

test('bars clip at the lookahead and the strike line without trimming the clipped edge twice', () => {
  const bounds = fallingBarBounds({ ...first, beat: 4.95 }, 0);
  assert.equal(bounds.bottom, STRIKE_HEIGHT + 4.95 * 0.083);
  assert.equal(bounds.top, STRIKE_HEIGHT + 5 * 0.083);
  assert.equal(fallingBarBounds({ ...first, beat: 5 }, 0), null);
  assert.equal(fallingBarBounds(first, 0.5).bottom, STRIKE_HEIGHT);
  assert.equal(fallingBarBounds(first, 1), null);
  assert.equal(fallingBarBounds({ ...first, expired: true }, 0), null);
});

test('Flow shows upcoming bars but no ready keys before Play or during the count-in', () => {
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  assert.ok(fallingBarBounds(engine.target, engine.beat).bottom > STRIKE_HEIGHT);
  assert.equal(fallingCueNotes(engine).size, 0);
  engine.start(0);
  engine.update(1839);
  assert.equal(fallingCueNotes(engine).size, 0);
  engine.pause(1840);
  assert.equal(fallingCueNotes(engine).size, 0);
});

test('Flow ready cues match scoring at the inclusive early and late hit-window edges', () => {
  for (const [now, ready] of [[1839, false], [1840, true], [2160, true], [2161, false]]) {
    const engine = new PracticeEngine({ piece, mode: 'flow' });
    engine.start(0);
    engine.update(1800);
    if (now >= 2000) engine.update(2000);
    engine.update(now);
    assert.equal(fallingCueNotes(engine).has(64), ready, now);
    engine.noteOn(64, 90, now);
    assert.equal(engine.hits, Number(ready), now);
  }
});

test('an early Flow hit clears the cue until the next note actually becomes playable', () => {
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  engine.start(0);
  engine.noteOn(64, 90, 1900);
  engine.noteOff(64);
  assert.equal(engine.target.beat, 1);
  assert.equal(fallingCueNotes(engine).size, 0);
  engine.update(2900);
  assert.equal(fallingCueNotes(engine).get(64), repeat.notes[0]);
});

test('Wait mode highlights the whole current chord immediately and until it advances', () => {
  const chord = { ...first, notes: [...first.notes, { midi: 60, hand: 'left' }] };
  const engine = new PracticeEngine({ piece: { ...piece, events: [chord, repeat] } });
  assert.deepEqual([...fallingCueNotes(engine).values()], chord.notes);
  engine.noteOn(64, 90, 0);
  engine.noteOff(64);
  assert.deepEqual([...fallingCueNotes(engine).values()], chord.notes);
  engine.noteOn(60, 90, 1);
  assert.deepEqual([...fallingCueNotes(engine).values()], repeat.notes);
});
