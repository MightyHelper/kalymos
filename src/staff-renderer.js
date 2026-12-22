import { staffNote } from './music.js';

const WIDTH = 1024;
const HEIGHT = 340;
const STEP = 7;
const LEFT = 140;
const RIGHT = 1000;
const TREBLE = 145;
const BASS = 283;
const INK = '#24262b';
const SHARP_LETTERS = [3, 0, 4, 1, 5, 2, 6];
const SHARP_STEPS = [[8, 5, 9, 6, 3, 7, 4], [6, 3, 7, 4, 1, 5, 2]];
const ACCIDENTALS = { '#': '♯', b: '♭', natural: '♮' };

function feedbackLabel({ type, event, midi, count }, mode) {
  if (midi === undefined) return count === 1 ? 'Missed 1 note' : 'Missed ' + count + ' notes';
  const note = event?.notes.find((note) => note.midi === midi);
  const { letter, accidental } = staffNote(midi, undefined, note?.spelling);
  const name = 'CDEFGAB'[letter] + (accidental === 'natural' ? '' : ACCIDENTALS[accidental]) + (Math.floor(midi / 12) - 1);
  return (type === 'hit' ? 'Correct' : mode === 'wait' ? 'Wrong note' : 'Extra note') + ' · ' + name;
}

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

function rest(ctx, x, bottom, duration, whole = false) {
  ctx.fillStyle = ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  const y = bottom - 4 * STEP;
  if (whole) ctx.fillRect(x - 9, y - 2 * STEP, 18, 5);
  else if (duration === 2) ctx.fillRect(x - 7, y - 5, 14, 5);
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

function stemsUp(notes) {
  return notes.reduce((sum, note) => sum + note.step, 0) / notes.length < 4;
}

function chord(ctx, { notes, x, duration }, bottom, accidentals, sharps, up = stemsUp(notes), beamY) {
  const headRadius = 9;
  const off = up ? headRadius : -headRadius;
  let previous = -Infinity;
  let displaced = false;
  const heads = notes.map((note) => {
    displaced = note.step - previous === 1 && !displaced;
    previous = note.step;
    return { note, nx: x + (displaced ? off * 2 : 0) };
  });
  const accidentalRight = Math.min(...heads.map(({ nx }) => nx)) - headRadius - 3;
  for (const { note, nx } of heads) {
    const y = bottom - note.step * STEP;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.7;
    for (const step of note.ledger) line(ctx, nx - 14, bottom - step * STEP, nx + 14, bottom - step * STEP);
    const last = accidentals.get(note.step) ?? (sharps.includes(note.letter) ? '#' : 'natural');
    if (note.accidental !== last) {
      ctx.fillStyle = INK;
      ctx.font = '23px serif';
      ctx.textAlign = 'right';
      ctx.fillText(ACCIDENTALS[note.accidental], accidentalRight, y + 7);
      ctx.textAlign = 'left';
      accidentals.set(note.step, note.accidental);
    }
    ctx.fillStyle = ctx.strokeStyle = note.color;
    ctx.beginPath();
    ctx.ellipse(nx, y, headRadius, 5.4, -0.29, 0, Math.PI * 2);
    if (duration === 2) ctx.stroke();
    else ctx.fill();
    if (duration === 1.5) {
      ctx.beginPath();
      ctx.arc(nx + 15, y - (note.step % 2 === 0 ? STEP : 0), 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const yStart = bottom - (up ? notes[0].step : notes.at(-1).step) * STEP;
  const yEnd = beamY ?? bottom - (up ? notes.at(-1).step : notes[0].step) * STEP + (up ? -34 : 34);
  ctx.strokeStyle = notes.every((note) => note.color === notes[0].color) ? notes[0].color : INK;
  line(ctx, x + off, yStart, x + off, yEnd);
  if (duration === 0.5 && beamY === undefined) {
    ctx.beginPath();
    ctx.moveTo(x + off, yEnd);
    ctx.quadraticCurveTo(x + off + 17, yEnd + (up ? 13 : -13), x + off + 10, yEnd + (up ? 22 : -22));
    ctx.stroke();
  }
}

function drawMeasure(ctx, events, meter, start, bottom, noteX, center, sharps) {
  if (!events.length) {
    rest(ctx, center, bottom, meter, true);
    return;
  }
  const accidentals = new Map();
  function gap(from, to) {
    for (let beat = from; beat < to;) {
      const remaining = to - beat;
      const duration = beat % 2 === 0 && remaining >= 2 ? 2 :
        Number.isInteger(beat) && remaining >= 1 ? 1 : 0.5;
      rest(ctx, noteX(start + beat), bottom, duration);
      beat += duration;
    }
  }
  let beat = 0;
  for (let i = 0; i < events.length; i++) {
    const current = events[i];
    const next = events[i + 1];
    gap(beat, current.beat - start);
    if (current.duration === 0.5 && next?.duration === 0.5 &&
        Number.isInteger(current.beat) && next.beat === current.beat + 0.5) {
      const notes = [...current.notes, ...next.notes];
      const up = stemsUp(notes);
      const steps = notes.map((note) => note.step);
      const y = bottom - (up ? Math.max(...steps) : Math.min(...steps)) * STEP + (up ? -34 : 34);
      chord(ctx, current, bottom, accidentals, sharps, up, y);
      chord(ctx, next, bottom, accidentals, sharps, up, y);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      const off = up ? 9 : -9;
      line(ctx, current.x + off, y, next.x + off, y);
      beat = next.beat - start + next.duration;
      i++;
    } else {
      chord(ctx, current, bottom, accidentals, sharps);
      beat = current.beat - start + current.duration;
    }
  }
  gap(beat, meter);
}

export function createStaffCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * 2;
  canvas.height = HEIGHT * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  let lastPiece;
  let lastFrame;
  let lastFeedback;

  function draw(engine, now) {
    const { piece, beat, target, feedback, hits, misses } = engine;
    const flash = feedback && now - feedback.at < 900 ? feedback : null;
    const cursor = Math.max(0, Math.round(beat * 48) / 48);
    const measure = Math.max(0, Math.floor(beat / piece.meter));
    const finalMeasure = Math.floor((piece.events.at(-1)?.beat ?? 0) / piece.meter);
    const page = engine.mode === 'flow' ? Math.min(measure, Math.max(0, finalMeasure - 1)) :
      Math.floor(measure / 2) * 2;
    const token = [cursor, page, engine.index, hits, misses].join('/');
    if (lastPiece === piece && lastFrame === token && lastFeedback === flash) return false;
    lastPiece = piece;
    lastFrame = token;
    lastFeedback = flash;

    const start = page * piece.meter;
    const signature = SHARP_LETTERS.slice(0, piece.sharps ?? 0);
    const left = LEFT + signature.length * 23;
    const middle = (left + RIGHT) / 2;
    const width = (RIGHT - left) / (2 * piece.meter);
    const noteX = (eventBeat) => left + (eventBeat - start + 0.35) * width;
    ctx.fillStyle = '#faf3e5';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = INK;
    ctx.font = '600 26px system-ui';
    ctx.fillText(piece.title, 36, 38);
    ctx.textAlign = 'right';
    ctx.font = '19px system-ui';
    ctx.fillText(engine.done ? 'Complete' : 'Measures ' + (page + 1) + '–' + (page + 2), RIGHT, 38);
    ctx.textAlign = 'left';

    if (!engine.done) {
      const x = engine.mode === 'flow' ? noteX(cursor) : noteX(target?.beat ?? cursor);
      const wrongTarget = engine.mode === 'wait' && flash?.type === 'miss' && flash.event === target;
      ctx.fillStyle = wrongTarget ? '#f4cfca' : '#f0dfba';
      ctx.fillRect(x - 17, 59, 34, 254);
      ctx.strokeStyle = wrongTarget ? '#a0473c' : '#b4893f';
      ctx.lineWidth = 1;
      line(ctx, x, 59, x, 313);
    }
    ctx.strokeStyle = ctx.fillStyle = INK;
    ctx.lineWidth = 1.5;
    for (const [i, bottom] of [TREBLE, BASS].entries()) {
      for (let i = 0; i <= 8; i += 2) line(ctx, 29, bottom - i * STEP, RIGHT, bottom - i * STEP);
      ctx.font = '27px serif';
      signature.forEach((_, j) => ctx.fillText('♯', 105 + j * 23, bottom - SHARP_STEPS[i][j] * STEP + 8));
      ctx.font = 'bold 25px serif';
      ctx.fillText(piece.meter, left - 35, bottom - 28);
      ctx.fillText('4', left - 35, bottom - 4);
    }
    for (const x of [29, middle, RIGHT]) line(ctx, x, TREBLE - 8 * STEP, x, BASS);
    clefs(ctx);

    for (let bar = page; bar < page + 2 && bar <= finalMeasure && engine.events.length; bar++) {
      const from = bar * piece.meter;
      const events = engine.events.filter(({ beat }) => beat >= from && beat < from + piece.meter);
      const center = bar === page ? (left + middle) / 2 : (middle + RIGHT) / 2;
      for (const [i, hand] of ['right', 'left'].entries()) {
        const voice = events.map((event) => ({
          beat: event.beat, duration: event.duration, x: noteX(event.beat),
          notes: event.notes.filter((note) => note.hand === hand).map(({ midi, spelling }) => ({
            ...staffNote(midi, i ? 'bass' : 'treble', spelling),
            color: event.hit.has(midi) ? '#177145' : event.expired ? '#914a45' : event === target ? '#87601a' : INK,
          })).sort((a, b) => a.step - b.step),
        })).filter(({ notes }) => notes.length);
        drawMeasure(ctx, voice, piece.meter, from, i ? BASS : TREBLE, noteX, center, signature);
      }
    }
    if (flash) {
      ctx.fillStyle = flash.type === 'hit' ? '#177145' : '#914138';
      ctx.font = '600 24px system-ui';
      ctx.fillText(feedbackLabel(flash, engine.mode), 36, 324);
    }
    return true;
  }

  return { canvas, draw };
}
