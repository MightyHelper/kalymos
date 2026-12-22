import assert from 'node:assert/strict';
import test from 'node:test';
import { fallingBarBounds, fallingBars, fallingCueNotes, STRIKE_HEIGHT } from '../src/falling-notes.js';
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

test('an unplayed eighth note in fast Flow retains a visible tail through the late hit window', () => {
  const piece = { bpm: 170, events: [{ ...first, duration: 0.5 }] };
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  const event = engine.target;
  const countIn = 2 * engine.msPerBeat;
  engine.start(0);
  for (const lateMs of [145, 160]) {
    engine.update(countIn + lateMs);
    assert.equal(fallingCueNotes(engine).has(64), true);
    const bounds = fallingBarBounds(event, engine.beat, engine.flowHitWindowBeats);
    assert.equal(bounds?.bottom, STRIKE_HEIGHT);
    assert.ok(bounds.top > bounds.bottom);
  }
  engine.update(countIn + 161);
  assert.equal(fallingCueNotes(engine).size, 0);
  assert.equal(fallingBarBounds(event, engine.beat, engine.flowHitWindowBeats), null);
});

test('a late eighth-note tail leaves a gap before the next eighth note on the same key at 180 BPM', () => {
  const eighth = { ...first, duration: 0.5 };
  const piece = { bpm: 180, events: [eighth, { ...eighth, beat: 0.5 }] };
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  const countIn = 2 * engine.msPerBeat;
  engine.start(0);
  for (const lateMs of [130, 150, 160]) {
    engine.update(countIn + lateMs);
    const [next, late] = [...fallingBars(engine)];
    assert.equal(late.bottom, STRIKE_HEIGHT);
    assert.ok(late.top > late.bottom);
    assert.ok(next.bottom > late.top);
    assert.equal(next.bottom, fallingBarBounds(piece.events[1], engine.beat).bottom);
    assert.equal(fallingCueNotes(engine).has(64), true);
  }
  engine.update(countIn + 161);
  assert.equal([...fallingBars(engine)].length, 1);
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
