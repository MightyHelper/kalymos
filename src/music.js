import { pianoKey } from './piano-layout.js';

const pitch = [
  [0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0],
  [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0],
];

export function staffNote(midi, clef = midi < 60 ? 'bass' : 'treble', spelling = '#') {
  if (!pianoKey(midi) || !['bass', 'treble'].includes(clef) || !['#', 'b'].includes(spelling)) return null;
  let [letter, accidental] = pitch[midi % 12];
  if (accidental && spelling === 'b') {
    letter++;
    accidental = -1;
  }
  const step = Math.floor(midi / 12) * 7 + letter - (clef === 'treble' ? 37 : 25);
  const ledger = [];
  for (let i = -2; i >= step; i -= 2) ledger.push(i);
  for (let i = 10; i <= step; i += 2) ledger.push(i);
  return { clef, step, letter, accidental: accidental === 1 ? '#' : accidental === -1 ? 'b' : 'natural', ledger };
}

function event(beat, right, left = [], duration = 1) {
  return {
    beat, duration, notes: [
      ...right.map((midi) => ({ midi, hand: 'right' })),
      ...left.map((midi) => ({ midi, hand: 'left' })),
    ],
  };
}

function melody(notes) {
  let beat = 0;
  return notes.map((value) => {
    const [midi, duration = 1] = Array.isArray(value) ? value : [value];
    const next = event(beat, [midi], [], duration);
    beat += duration;
    return next;
  });
}

export const PIECES = {
  scale: { title: 'C Major Scale', bpm: 72, meter: 4, events: melody([60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, [60, 2]]) },
  ode: { title: 'Ode to Joy', bpm: 84, meter: 4, events: melody([64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, [64, 1.5], [62, 0.5], [62, 2], 64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, [62, 1.5], [60, 0.5], [60, 2]]) },
  cadence: { title: 'Two-Hand Cadence', bpm: 64, meter: 4, events: [
    event(0, [60, 64, 67], [48], 2), event(2, [60, 65, 69], [53], 2),
    event(4, [62, 65, 71], [55], 2), event(6, [64, 67, 72], [48], 2),
  ] },
  minuet: { title: 'Minuet in G (Petzold), opening', bpm: 76, meter: 3, sharps: 1, events: melody([
    74, [67, 0.5], [69, 0.5], [71, 0.5], [72, 0.5], 74, 67, 67,
    76, [72, 0.5], [74, 0.5], [76, 0.5], [78, 0.5], 79, 67, 67,
  ]) },
};

const levels = {
  beginner: { bpm: 66, right: [60, 62, 64, 65, 67], left: [] },
  intermediate: { bpm: 78, right: [60, 62, 64, 65, 67, 69, 71, 72], left: [48, 50, 52, 53, 55, 57, 59, 60] },
  advanced: { bpm: 92, right: [60, 62, 64, 65, 67, 69, 71, 72, 74, 76], left: [43, 45, 47, 48, 50, 52, 53, 55, 57, 59] },
};

export function generateExercise(difficulty, seed) {
  if (!Object.hasOwn(levels, difficulty) || !Number.isInteger(seed)) throw new RangeError('Expected a difficulty and integer seed');
  const { bpm, right, left } = levels[difficulty];
  let state = seed >>> 0;
  const random = (n) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * n);
  };
  const events = [];
  const meter = 4;
  const chromaticGroups = new Map();
  let degree = 0;
  for (let beat = 0; beat < 16;) {
    const last = beat === 15;
    const advanced = difficulty === 'advanced';
    const duration = advanced && (beat % meter === 2 || beat % 1 === 0.5) ? 0.5 : 1;
    const bass = left.length && (advanced || beat % meter === 0) ? [last ? 48 : left[random(left.length)]] : [];
    const useRight = advanced || !left.length || beat % meter !== 2;
    const notes = useRight ? [last ? 60 : right[degree]] : [left[random(left.length)]];
    let spelling;
    if (advanced && !last && (beat % meter === 1 || random(5) === 0)) {
      spelling = [4, 11].includes(notes[0] % 12) ? 'b' : '#';
      notes[0] += spelling === 'b' ? -1 : 1;
    }
    if (advanced && beat % meter === 0) {
      const third = right[Math.min(right.length - 1, degree + 2)];
      notes.push(third > notes[0] ? third : notes[0] + 4);
    }
    const lower = bass.filter((midi) => !notes.includes(midi));
    const next = event(beat, useRight ? notes : [], useRight ? lower : notes, duration);
    if (spelling) {
      const [midi, upper] = notes;
      const groupKey = Math.floor(beat / meter) + '/' + (midi % 12);
      const group = chromaticGroups.get(groupKey) ?? { spelling, notes: [] };
      if (upper !== undefined && staffNote(midi, 'treble', 'b').step === staffNote(upper, 'treble').step) {
        group.spelling = '#';
      }
      group.notes.push(next.notes[0]);
      chromaticGroups.set(groupKey, group);
    }
    events.push(next);
    degree = Math.max(0, Math.min(right.length - 1, degree + random(5) - 2));
    beat += duration;
  }
  for (const { spelling, notes } of chromaticGroups.values()) {
    for (const note of notes) note.spelling = spelling;
  }
  return { title: 'Generated · ' + difficulty, bpm, meter, events };
}
