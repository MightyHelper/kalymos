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
