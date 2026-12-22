export const STRIKE_HEIGHT = 0.024;
const LOOKAHEAD = 5;
const METERS_PER_BEAT = 0.083;
const BAR_GAP = 0.012;

export function fallingBarBounds(event, beat) {
  const distance = event.beat - beat;
  const gap = Math.min(BAR_GAP / METERS_PER_BEAT, event.duration / 4);
  const bottom = Math.max(0, distance);
  const top = Math.min(LOOKAHEAD, distance + event.duration - gap);
  if (event.expired || top <= bottom) return null;
  return {
    bottom: STRIKE_HEIGHT + bottom * METERS_PER_BEAT,
    top: STRIKE_HEIGHT + top * METERS_PER_BEAT,
  };
}

export function fallingCueNotes(engine) {
  const cues = new Map();
  if (engine.mode === 'wait') {
    for (const note of engine.target?.notes ?? []) cues.set(note.midi, note);
  } else {
    for (const event of engine.flowHitEvents()) {
      for (const note of event.notes) {
        if (!cues.has(note.midi) && !event.hit.has(note.midi)) cues.set(note.midi, note);
      }
    }
  }
  return cues;
}
