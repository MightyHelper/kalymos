import { staffNote } from './music.js';

const WIDTH = 1024;
const HEIGHT = 340;
const STEP = 7;
const LEFT = 140;
const RIGHT = 1000;
const TREBLE = 145;
const BASS = 283;
const INK = '#24262b';
export const STAFF_BACKGROUND = '#faf3e5';
export const STAFF_WIDTH = 1.13;
export const STAFF_HEIGHT = 0.375;

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function clefs(ctx) {
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(71, TREBLE + 20);
  ctx.bezierCurveTo(51, TREBLE + 46, 45, TREBLE + 15, 59, TREBLE + 19);
  ctx.bezierCurveTo(86, TREBLE + 40, 53, TREBLE - 61, 57, TREBLE - 77);
  ctx.bezierCurveTo(63, TREBLE - 103, 83, TREBLE - 74, 64, TREBLE - 57);
  ctx.bezierCurveTo(17, TREBLE - 19, 39, TREBLE + 3, 65, TREBLE - 1);
  ctx.bezierCurveTo(91, TREBLE - 6, 81, TREBLE - 39, 60, TREBLE - 27);
  ctx.bezierCurveTo(47, TREBLE - 19, 56, TREBLE - 9, 62, TREBLE - 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(58, BASS - 42);
  ctx.bezierCurveTo(62, BASS - 72, 113, BASS - 55, 73, BASS - 23);
  ctx.quadraticCurveTo(64, BASS - 15, 50, BASS - 9);
  ctx.stroke();
  for (const [x, y, r] of [[58, BASS - 43, 6], [92, BASS - 49, 3], [92, BASS - 35, 3]]) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function rest(ctx, x, bottom, duration) {
  ctx.fillStyle = ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  const y = bottom - 4 * STEP;
  if (duration === 2) ctx.fillRect(x - 7, y - 5, 14, 5);
  else {
    ctx.beginPath();
    if (duration === 0.5) {
      ctx.moveTo(x + 3, y - 8);
      ctx.quadraticCurveTo(x - 8, y + 4, x - 6, y - 5);
      ctx.moveTo(x + 3, y - 8);
      ctx.lineTo(x - 3, y + 12);
    } else {
      ctx.moveTo(x - 4, y - 18);
      ctx.lineTo(x + 4, y - 9);
      ctx.lineTo(x - 3, y);
      ctx.lineTo(x + 4, y + 8);
      ctx.quadraticCurveTo(x - 11, y + 3, x - 3, y + 15);
    }
    ctx.stroke();
  }
}

function chord(ctx, notes, x, bottom, duration, accidentals) {
  const up = notes.reduce((sum, note) => sum + note.step, 0) / notes.length < 4;
  const off = up ? 9 : -9;
  let previous = -Infinity;
  let displaced = false;
  for (const note of notes) {
    displaced = note.step - previous === 1 && !displaced;
    previous = note.step;
    const nx = x + (displaced ? off * 1.55 : 0);
    const y = bottom - note.step * STEP;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.7;
    for (const step of note.ledger) line(ctx, nx - 14, bottom - step * STEP, nx + 14, bottom - step * STEP);
    const last = accidentals.get(note.step) ?? 'natural';
    if (note.accidental !== last) {
      ctx.fillStyle = INK;
      ctx.font = '23px serif';
      ctx.fillText({ '#': '♯', b: '♭', natural: '♮' }[note.accidental], x - 24, y + 7);
      accidentals.set(note.step, note.accidental);
    }
    ctx.fillStyle = ctx.strokeStyle = note.color;
    ctx.beginPath();
    ctx.ellipse(nx, y, 9, 5.4, -0.29, 0, Math.PI * 2);
    if (duration === 2) ctx.stroke();
    else ctx.fill();
  }
  const yStart = bottom - (up ? notes[0].step : notes.at(-1).step) * STEP;
  const yEnd = bottom - (up ? notes.at(-1).step : notes[0].step) * STEP + (up ? -34 : 34);
  ctx.strokeStyle = notes.every((note) => note.color === notes[0].color) ? notes[0].color : INK;
  line(ctx, x + off, yStart, x + off, yEnd);
  if (duration === 0.5) {
    ctx.beginPath();
    ctx.moveTo(x + off, yEnd);
    ctx.quadraticCurveTo(x + off + 17, yEnd + (up ? 13 : -13), x + off + 10, yEnd + (up ? 22 : -22));
    ctx.stroke();
  }
}

export function createStaffCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * 2;
  canvas.height = HEIGHT * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  let lastEvents;
  let lastPage;
  let lastIndex;
  let lastHits;
  const playhead = { visible: false, x: 0, hit: false };

  function draw(engine, now) {
    const { piece, beat, target, feedback, hits } = engine;
    const flash = feedback && now - feedback.at < 300 ? feedback : null;
    const cursor = Math.max(0, Math.round(beat * 48) / 48);
    const measure = Math.max(0, Math.floor(beat / piece.meter));
    const finalMeasure = Math.floor((piece.events.at(-1)?.beat ?? 0) / piece.meter);
    const page = engine.mode === 'flow' ? Math.min(measure, Math.max(0, finalMeasure - 1)) :
      Math.floor(measure / 2) * 2;
    const start = page * piece.meter;
    const end = start + 2 * piece.meter;
    const width = (RIGHT - LEFT) / (2 * piece.meter);
    const noteX = (eventBeat) => LEFT + (eventBeat - start + 0.35) * width;
    playhead.visible = !engine.done;
    playhead.x = noteX(engine.mode === 'flow' ? cursor : target?.beat ?? cursor);
    playhead.hit = flash?.type === 'hit';
    if (lastEvents === engine.events && lastPage === page && lastIndex === engine.index && lastHits === hits) return false;
    lastEvents = engine.events;
    lastPage = page;
    lastIndex = engine.index;
    lastHits = hits;

    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = INK;
    ctx.font = '600 26px system-ui';
    ctx.fillText(piece.title, 36, 38);
    ctx.textAlign = 'right';
    ctx.font = '19px system-ui';
    ctx.fillText(engine.done ? 'Complete' : 'Measures ' + (page + 1) + '–' + (page + 2), RIGHT, 38);
    ctx.textAlign = 'left';

    ctx.strokeStyle = ctx.fillStyle = INK;
    ctx.lineWidth = 1.5;
    for (const bottom of [TREBLE, BASS]) {
      for (let i = 0; i <= 8; i += 2) line(ctx, 29, bottom - i * STEP, RIGHT, bottom - i * STEP);
      ctx.font = 'bold 25px serif';
      ctx.fillText(piece.meter, 105, bottom - 28);
      ctx.fillText('4', 105, bottom - 4);
    }
    for (const x of [29, (LEFT + RIGHT) / 2, RIGHT]) line(ctx, x, TREBLE - 8 * STEP, x, BASS);
    clefs(ctx);

    const accidentals = [new Map(), new Map()];
    let lastMeasure = -1;
    for (const event of engine.events) {
      if (event.beat < start || event.beat >= end) continue;
      const currentMeasure = Math.floor(event.beat / piece.meter);
      if (lastMeasure !== currentMeasure) accidentals.forEach((state) => state.clear());
      lastMeasure = currentMeasure;
      for (const [i, hand] of ['right', 'left'].entries()) {
        const bottom = i ? BASS : TREBLE;
        const x = noteX(event.beat);
        const notes = event.notes.filter((note) => note.hand === hand).map(({ midi }) => ({
          ...staffNote(midi, i ? 'bass' : 'treble'),
          color: event.hit.has(midi) ? '#177145' : event.expired ? '#914a45' : event === target ? '#87601a' : INK,
        })).sort((a, b) => a.step - b.step);
        if (notes.length) chord(ctx, notes, x, bottom, event.duration, accidentals[i]);
        else rest(ctx, x, bottom, event.duration);
      }
    }
    return true;
  }

  return { canvas, draw, playhead };
}

export function positionStaffPlayhead(playhead, highlight, line) {
  const left = Math.max(0, playhead.x - 17);
  const right = Math.min(WIDTH, playhead.x + 17);
  const y = (HEIGHT / 2 - 186) * STAFF_HEIGHT / HEIGHT;
  highlight.visible = playhead.visible && right > left;
  if (highlight.visible) {
    highlight.position.x = ((left + right) / 2 / WIDTH - 0.5) * STAFF_WIDTH;
    highlight.position.y = y;
    highlight.scale.x = (right - left) * STAFF_WIDTH / WIDTH;
    highlight.scale.y = 254 * STAFF_HEIGHT / HEIGHT;
    highlight.material.color.set(playhead.hit ? '#c5e9cc' : '#f0dfba');
  }
  line.visible = playhead.visible && playhead.x >= 0 && playhead.x <= WIDTH;
  if (line.visible) {
    line.position.x = (playhead.x / WIDTH - 0.5) * STAFF_WIDTH;
    line.position.y = y;
    line.scale.x = STAFF_WIDTH / WIDTH;
    line.scale.y = 254 * STAFF_HEIGHT / HEIGHT;
  }
}
