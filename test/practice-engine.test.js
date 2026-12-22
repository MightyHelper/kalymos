import assert from 'node:assert/strict';
import test from 'node:test';
import { PracticeEngine } from '../src/practice-engine.js';

const piece = {
  bpm: 60, meter: 4, events: [
    { beat: 0, duration: 1, notes: [{ midi: 60 }, { midi: 64 }] },
    { beat: 1, duration: 1, notes: [{ midi: 60 }] },
  ],
};

test('wait mode scores a chord one note at a time and requires a fresh press for a repeated note', () => {
  const engine = new PracticeEngine({ piece });
  engine.noteOn(61, 80, 0);
  assert.equal(engine.feedback.type, 'miss');
  assert.equal(engine.feedback.midi, 61);
  engine.noteOn(60, 80, 200);
  engine.noteOn(60, 80, 201);
  assert.equal(engine.index, 0);
  engine.noteOn(64, 80, 500);
  assert.equal(engine.beat, 1);
  assert.equal(engine.feedback.type, 'hit');
  engine.noteOn(60, 80, 600);
  assert.equal(engine.index, 1);
  engine.noteOn(60, 0, 700);
  assert.equal(engine.pressed.has(60), false);
  engine.noteOn(60, 80, 1500);
  assert.equal(engine.done, true);
  assert.deepEqual(engine.stats(), { hits: 3, misses: 1, streak: 3, accuracy: 75, notesPerMinute: 120 });
});

test('flow counts in, scores timely notes, and expires unplayed notes', () => {
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  engine.noteOn(60, 80, 0);
  engine.noteOff(60);
  engine.start(1000);
  engine.noteOn(60, 80, 1500);
  engine.noteOff(60);
  assert.equal(engine.stats().misses, 0);
  engine.noteOn(60, 80, 2900);
  assert.equal(engine.target.hit.size, 1);
  engine.noteOff(60);
  engine.update(3161);
  assert.equal(engine.stats().misses, 1);
  assert.equal(engine.feedback.type, 'miss');
  assert.equal(engine.feedback.midi, undefined);
  assert.equal(engine.feedback.count, 1);
  engine.noteOn(62, 80, 3700);
  engine.noteOn(60, 80, 4110);
  assert.equal(engine.done, true);
  assert.deepEqual(engine.stats(), { hits: 2, misses: 2, streak: 1, accuracy: 50, notesPerMinute: 108 });
});

test('pausing freezes flow and changing tempo does not jump the playhead', () => {
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  engine.start(0);
  engine.pause(1000);
  assert.equal(engine.beat, -1);
  engine.setTempo(120, 4000);
  engine.update(5000);
  assert.equal(engine.beat, -1);
  engine.start(5000);
  engine.update(5500);
  assert.equal(engine.beat, 0);
  assert.equal(engine.stats().accuracy, null);
});

test('empty exercises and invalid input do not score', () => {
  const engine = new PracticeEngine({ piece: { ...piece, events: [] } });
  engine.noteOn(60, 80, 100);
  engine.noteOn(110, 80, 200);
  assert.equal(engine.done, true);
  assert.equal(engine.pressed.size, 1);
  assert.equal(engine.stats().accuracy, null);
  assert.throws(() => engine.setTempo(0, 200), RangeError);
  assert.throws(() => engine.reset({ mode: 'unknown' }), RangeError);
});

test('XR interruption pauses without counting elapsed time or scoring MIDI until visible', () => {
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  engine.setXRState(true);
  engine.start(0);
  for (let t = 500; t <= 2000; t += 500) engine.update(t);
  engine.noteOn(60, 80, 2000);
  engine.setXRState(true, true, 2600);
  engine.start(3000);
  engine.noteOn(64, 80, 3100);
  engine.update(5500);
  assert.equal(engine.beat, 0);
  assert.equal(engine.index, 0);
  assert.equal(engine.hits, 1);
  assert.equal(engine.misses, 0);
  engine.setXRState(true, false, 6000);
  assert.equal(engine.paused, 2600);
  engine.start(6000);
  engine.noteOn(64, 80, 6080);
  assert.equal(engine.index, 1);
  assert.equal(engine.misses, 0);
});

test('unexpected XR frame gaps pause before expiring notes, but desktop updates are unchanged', () => {
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  engine.setXRState(true);
  engine.start(0);
  engine.update(500);
  assert.equal(engine.beat, -1.5);
  engine.noteOn(60, 80, 4500);
  assert.equal(engine.paused, 4500);
  assert.equal(engine.beat, -1.5);
  assert.equal(engine.misses, 0);
  assert.equal(engine.elapsedMs, 0);
  engine.setXRState(false);
  engine.start(5000);
  engine.update(9000);
  assert.equal(engine.misses, 3);
});

test('frequent MIDI input cannot advance the XR playhead or mask a missing frame', () => {
  const engine = new PracticeEngine({ piece, mode: 'flow' });
  engine.setXRState(true);
  engine.start(0);
  engine.update(500);
  engine.update(1000);
  for (let t = 1100; t <= 1600; t += 100) {
    engine.noteOff(60);
    engine.noteOn(60, 80, t);
  }
  assert.equal(engine.paused, 1600);
  engine.update(2900);
  assert.equal(engine.beat, -1);
  assert.equal(engine.elapsedMs, 0);
  assert.equal(engine.hits, 0);
  assert.equal(engine.misses, 0);
  assert.equal(engine.index, 0);
  engine.start(3000);
  engine.update(3500);
  engine.update(4000);
  engine.noteOff(60);
  engine.noteOn(60, 80, 4010);
  engine.noteOn(64, 80, 4020);
  assert.equal(engine.index, 1);
});

test('an empty or unstarted XR attempt does not start from hidden MIDI input', () => {
  for (const nextPiece of [piece, { ...piece, events: [] }]) {
    const engine = new PracticeEngine({ piece: nextPiece });
    engine.setXRState(true, true, 10);
    engine.noteOn(60, 80, 20);
    engine.start(25);
    assert.equal(engine.started, null);
    assert.equal(engine.hits, 0);
    assert.equal(engine.pressed.size, 0);
  }
});
