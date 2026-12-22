export const PIANO_WIDTH = 1.224;
export const BLACK_KEY_Z = -0.027;
export const FIRST_NOTE = 21;
export const LAST_NOTE = 108;

const whiteWidth = PIANO_WIDTH / 52;
const blackSteps = new Set([1, 3, 6, 8, 10]);
let whites = 0;

export const PIANO_KEYS = Object.freeze(Array.from({ length: LAST_NOTE - FIRST_NOTE + 1 }, (_, i) => {
  const midi = FIRST_NOTE + i;
  const black = blackSteps.has(midi % 12);
  const x = (black ? whites : whites++ + 0.5) * whiteWidth - PIANO_WIDTH / 2;
  return Object.freeze({ midi, x, width: whiteWidth * (black ? 0.58 : 1), black });
}));

export function pianoKey(midi) {
  return Number.isInteger(midi) ? PIANO_KEYS[midi - FIRST_NOTE] ?? null : null;
}

export function pianoKeyColor(key, pressed, cueColor, sustained) {
  if (pressed) return '#71ffb1';
  return cueColor ?? (sustained ? '#ac99c5' : key.black ? '#22252d' : '#eeebe3');
}
