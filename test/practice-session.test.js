import assert from 'node:assert/strict';
import test from 'node:test';
import { PracticeSession } from '../src/practice-session.js';

function memory(value) {
  return {
    getItem: () => value,
    setItem: (_key, next) => { value = next; },
  };
}

test('reload restores settings, exact exercise seed and a paused, resumable attempt', () => {
  const storage = memory();
  const practice = new PracticeSession(storage, 123);
  practice.select({ piece: 'generated', difficulty: 'advanced', mode: 'flow' }, 0);
  practice.newExercise();
  practice.setNotation('Both');
  practice.setTempo(120, 0);
  const { engine } = practice;
  engine.start(0);
  const note = engine.target.notes[0].midi;
  engine.noteOn(note, 80, 1020);
  engine.noteOn(21, 80, 1030);
  practice.save();
  const restored = new PracticeSession(storage, 999);
  assert.deepEqual(restored.settings, { piece: 'generated', difficulty: 'advanced', mode: 'flow', notation: 'Both', seed: 124 });
  assert.equal(restored.engine.bpm, 120);
  assert.deepEqual(restored.engine.piece, engine.piece);
  assert.deepEqual(restored.engine.snapshot(), engine.snapshot());
  assert.equal(restored.engine.paused, 0);
  assert.equal(restored.engine.pressed.size, 0);
  restored.engine.update(10000);
  assert.equal(restored.engine.misses, 1);
  restored.engine.start(10000);
  for (const n of restored.engine.target.notes) {
    if (n.midi !== note) restored.engine.noteOn(n.midi, 80, 10020);
  }
  assert.equal(restored.engine.index, 1);
});

test('piece and practice-mode switches keep independent attempts, custom tempos and completion', () => {
  const storage = memory();
  const practice = new PracticeSession(storage);
  const { engine } = practice;
  practice.setTempo(99, 0);
  engine.noteOn(60, 80, 1);
  practice.select({ mode: 'flow' }, 2);
  assert.equal(engine.hits, 0);
  assert.equal(engine.bpm, 99);
  engine.start(10);
  engine.update(3000);
  assert.ok(engine.misses > 0);
  practice.select({ piece: 'cadence', mode: 'wait' }, 3000);
  practice.setTempo(87, 3000);
  for (const event of engine.piece.events) for (const note of event.notes) {
    engine.noteOn(note.midi, 80, 3001);
    engine.noteOff(note.midi);
  }
  assert.equal(engine.done, true);
  practice.select({ piece: 'scale' }, 3002);
  assert.equal(engine.bpm, 99);
  assert.equal(engine.hits, 1);
  assert.equal(engine.index, 1);
  practice.select({ mode: 'flow' }, 3003);
  assert.ok(engine.misses > 0);
  practice.select({ piece: 'cadence', mode: 'wait' }, 3004);
  assert.equal(engine.bpm, 87);
  assert.equal(engine.done, true);
  assert.equal(new PracticeSession(storage).engine.done, true);
});

test('Restart clears only the current attempt; New exercise clears older generated progress', () => {
  const storage = memory();
  const practice = new PracticeSession(storage, 123);
  const { engine } = practice;
  practice.select({ piece: 'generated' }, 0);
  engine.noteOn(engine.target.notes[0].midi, 80, 10);
  practice.select({ difficulty: 'advanced' }, 20);
  engine.noteOn(engine.target.notes[0].midi, 80, 30);
  assert.equal(engine.hits, 1);
  practice.restart();
  const restored = new PracticeSession(storage);
  assert.equal(restored.engine.hits, 0);
  assert.equal(restored.engine.index, 0);
  assert.equal(restored.engine.started, null);
  restored.select({ difficulty: 'beginner' }, 40);
  assert.equal(restored.engine.hits, 1);
  restored.newExercise();
  assert.equal(restored.settings.seed, 124);
  assert.equal(restored.engine.hits, 0);
  restored.select({ difficulty: 'advanced' }, 50);
  assert.equal(restored.engine.hits, 0);
});

test('missing, denied, malformed and invalid storage leave practice functional', () => {
  const denied = { getItem() { throw Error(); }, setItem() { throw Error(); } };
  const invalid = memory(JSON.stringify({
    settings: { piece: ['ode'], notation: 'unknown', difficulty: 'unknown', mode: 'unknown', seed: -1 },
    tempos: { scale: '150' },
    attempts: { 'scale:wait': { started: true, index: 99 } },
  }));
  for (const storage of [undefined, denied, memory('{'), invalid]) {
    const practice = new PracticeSession(storage, 2);
    assert.deepEqual(practice.settings, { piece: 'scale', difficulty: 'beginner', mode: 'wait', notation: 'Standard', seed: 2 });
    assert.equal(practice.engine.bpm, 72);
    assert.equal(practice.engine.started, null);
    practice.engine.noteOn(60, 90, 10);
    practice.save();
    assert.equal(practice.engine.hits, 1);
  }
});

test('saving on pagehide does not overwrite a newer tab unless this tab changed', () => {
  for (const hasSavedAttempt of [false, true]) {
    const storage = memory();
    if (hasSavedAttempt) new PracticeSession(storage, 42).setTempo(90, 0);
    const idle = new PracticeSession(storage);
    const active = new PracticeSession(storage);
    active.engine.noteOn(60, 80, 10);
    active.save();
    idle.save();
    assert.equal(new PracticeSession(storage).engine.hits, 1);

    active.engine.noteOff(60);
    active.engine.noteOn(62, 80, 20);
    active.save();
    assert.equal(new PracticeSession(storage).engine.hits, 2);
  }
});
