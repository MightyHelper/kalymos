import assert from 'node:assert/strict';
import test from 'node:test';
import { generateExercise, PIECES, staffNote } from '../src/music.js';

test('staff steps and ledger lines follow each clef and spelling', () => {
  assert.equal(staffNote(64).step, 0);
  assert.equal(staffNote(43).step, 0);
  assert.deepEqual(staffNote(60).ledger, [-2]);
  assert.deepEqual(staffNote(60, 'bass').ledger, [10]);
  assert.equal(staffNote(61).accidental, '#');
  const flat = staffNote(61, 'treble', 'b');
  assert.equal(flat.accidental, 'b');
  assert.equal(flat.step, -1);
  assert.equal(staffNote(62).accidental, 'natural');
  assert.equal(staffNote(109), null);
  assert.equal(staffNote(60, 'alto'), null);
});

test('seeded exercises are reproducible and change with seed and difficulty', () => {
  const beginner = generateExercise('beginner', 0);
  assert.deepEqual(beginner, generateExercise('beginner', 0));
  assert.notDeepEqual(beginner.events, generateExercise('beginner', 1).events);
  assert.ok(beginner.events.every(({ notes }) => notes.length === 1 && notes[0].hand === 'right' &&
    [60, 62, 64, 65, 67].includes(notes[0].midi)));
  const intermediate = generateExercise('intermediate', 42);
  assert.ok(intermediate.events.some(({ notes }) => notes.some((note) => note.hand === 'left')));
  assert.ok(intermediate.events.every(({ notes }) => notes.every(({ midi, hand }) =>
    hand === 'left' ? midi >= 48 && midi <= 60 : midi >= 60 && midi <= 72)));
  const advanced = generateExercise('advanced', 42);
  assert.ok(advanced.events.some(({ notes }) => notes.length >= 3));
  assert.ok(advanced.events.some(({ notes }) => notes.some(({ midi }) => staffNote(midi).accidental !== 'natural')));
  for (const piece of [beginner, intermediate, advanced, ...Object.values(PIECES)]) {
    assert.ok(piece.events.length > 0);
    assert.ok(piece.events.every(({ beat, duration, notes }, i) =>
      (!i || beat >= piece.events[i - 1].beat + piece.events[i - 1].duration) &&
      duration > 0 && notes.length > 0 && new Set(notes.map(({ midi }) => midi)).size === notes.length &&
      notes.every(({ midi }) => midi >= 21 && midi <= 108)));
  }
});

test('unknown difficulty and absent or non-integer seeds are rejected', () => {
  assert.throws(() => generateExercise('toString', 0), RangeError);
  assert.throws(() => generateExercise('beginner'), RangeError);
  assert.throws(() => generateExercise('advanced', 0.2), RangeError);
});

test('the Minuet has one sharp and Ode phrases end in dotted-quarter, eighth, half', () => {
  assert.equal(PIECES.minuet.sharps, 1);
  for (const beat of [12, 28]) {
    assert.deepEqual(PIECES.ode.events.filter((event) => event.beat >= beat && event.beat < beat + 4)
      .map((event) => [event.beat - beat, event.duration]), [[0, 1.5], [1.5, 0.5], [2, 2]]);
  }
});

test('chromatic exercises spell lowered E and B as flats', () => {
  const { events } = generateExercise('advanced', 0);
  for (const [beat, midi, spelling] of [[1, 63, 'b'], [5, 70, 'b'], [13, 63, '#']]) {
    assert.deepEqual(events.find((event) => event.beat === beat).notes[0], { midi, hand: 'right', spelling });
  }
});

test('generated chromatic chord tones use distinct staff steps without changing their pitches', () => {
  const { events } = generateExercise('advanced', 13);
  const right = events.find(({ beat }) => beat === 12).notes.filter(({ hand }) => hand === 'right');
  assert.deepEqual(right.map(({ midi }) => midi), [75, 76]);
  const written = right.map(({ midi, spelling }) => staffNote(midi, 'treble', spelling));
  assert.deepEqual(written.map(({ step, accidental }) => [step, accidental]), [[6, '#'], [7, 'natural']]);
});

test('a chromatic pitch keeps its spelling within a measure, including a respelled chord tone', () => {
  for (const [seed, beats, midi] of [[8, [5, 6], 70], [13, [12, 13], 75]]) {
    const { events } = generateExercise('advanced', seed);
    const repeated = beats.map((beat) => events.find((event) => event.beat === beat).notes[0]);
    assert.deepEqual(repeated.map((note) => [note.midi, note.spelling]), [[midi, '#'], [midi, '#']]);
  }
});

test('a chord respelling does not change the spelling in another octave of its measure', () => {
  const { events } = generateExercise('advanced', 8950);
  const chord = events.find(({ beat }) => beat === 8).notes.filter(({ hand }) => hand === 'right');
  const lower = events.find(({ beat }) => beat === 11).notes[0];
  assert.deepEqual(chord.map(({ midi, spelling }) => [midi, spelling]), [[75, '#'], [76, undefined]]);
  assert.deepEqual([lower.midi, lower.spelling], [63, 'b']);
});
