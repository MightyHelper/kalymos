import assert from 'node:assert/strict';
import test from 'node:test';
import { PIECES } from '../src/music.js';
import { PracticeEngine } from '../src/practice-engine.js';
import { createStaffCanvas, positionStaffPlayhead, STAFF_HEIGHT, STAFF_WIDTH } from '../src/staff-renderer.js';

function setup(t) {
  const labels = [];
  const marks = [];
  const context = new Proxy({
    fillText(text, x, y) {
      labels.push(String(text));
      marks.push(['text', String(text), x, y]);
      marks.push(['align', String(text), this.textAlign]);
    },
    fillRect: (x, y, w, h) => marks.push(['rect', x, y, w, h]),
    arc: (x, y, r) => marks.push(['arc', x, y, r]),
    ellipse: (x, y, r) => marks.push(['head', x, y, r]),
    stroke() { marks.push(['stroke', this.lineWidth]); },
  }, {
    get: (target, key) => target[key] ?? (() => {}),
  });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { delete globalThis.document; });
  const staff = createStaffCanvas();
  let label;
  const draw = (engine, now = 0) => {
    labels.length = 0;
    marks.length = 0;
    if (staff.draw(engine, now)) label = labels.find((text) => text.startsWith('Measures') || text === 'Complete');
    return label;
  };
  return Object.assign(draw, { labels, marks });
}

test('Flow shows the next measure a full measure ahead without dropping the current measure', (t) => {
  const pageLabel = setup(t);
  const engine = new PracticeEngine({ piece: PIECES.ode, mode: 'flow' });
  for (const [beat, label] of [
    [-2, 'Measures 1–2'], [3.999, 'Measures 1–2'], [4, 'Measures 2–3'],
    [7, 'Measures 2–3'], [8, 'Measures 3–4'], [28, 'Measures 7–8'],
  ]) {
    engine.beat = beat;
    assert.equal(pageLabel(engine), label);
  }
});

test('cursor motion and expired feedback do not dirty the staff texture', (t) => {
  setup(t);
  const staff = createStaffCanvas();
  const engine = new PracticeEngine({ piece: PIECES.ode, mode: 'flow', bpm: 60 });
  assert.equal(staff.draw(engine, 0), true);
  const x = staff.playhead.x;
  engine.start(0);
  engine.update(1600);
  assert.equal(staff.draw(engine, 1600), false);
  engine.update(2050);
  assert.equal(staff.draw(engine, 2050), false);
  assert.ok(staff.playhead.x > x);

  engine.noteOn(65, 90, 2050);
  assert.equal(staff.draw(engine, 2050), false);
  engine.noteOn(64, 90, 2050);
  assert.equal(staff.draw(engine, 2050), true);
  assert.equal(staff.playhead.hit, true);
  engine.noteOff(64);
  assert.equal(staff.draw(engine, 2351), false);
  assert.equal(staff.playhead.hit, false);
  engine.update(3200);
  assert.equal(staff.draw(engine, 3200), true);
  engine.beat = 4;
  assert.equal(staff.draw(engine, 3200), true);
  engine.reset({ piece: { ...PIECES.ode, events: [] } });
  assert.equal(staff.draw(engine, 3200), true);
  assert.equal(staff.playhead.visible, false);
  assert.equal(staff.draw(engine, 3201), false);
});

test('cursor layer aligns with canvas coordinates and clips at the score edge', () => {
  const mesh = () => ({
    position: {}, scale: {}, material: { color: { set(value) { this.value = value; } } },
  });
  const highlight = mesh(), line = mesh();
  positionStaffPlayhead({ visible: true, hit: true, x: 512 }, highlight, line);
  assert.equal(line.position.x, 0);
  assert.equal(highlight.position.x, 0);
  assert.equal(highlight.scale.x, 34 * STAFF_WIDTH / 1024);
  assert.equal(line.position.y, (170 - 186) * STAFF_HEIGHT / 340);
  assert.equal(highlight.material.color.value, '#c5e9cc');
  positionStaffPlayhead({ visible: true, x: 1028 }, highlight, line);
  assert.equal(highlight.visible, true);
  assert.equal(highlight.scale.x, 13 * STAFF_WIDTH / 1024);
  assert.equal(line.visible, false);
  positionStaffPlayhead({ visible: false, x: 512 }, highlight, line);
  assert.equal(highlight.visible, false);
  assert.equal(line.visible, false);
});

test('the Minuet draws F-sharp on both staves, beams eighth pairs and centers whole-bar rests', (t) => {
  const draw = setup(t);
  const engine = new PracticeEngine({ piece: PIECES.minuet });
  draw(engine);
  assert.deepEqual(draw.marks.filter(([kind, label]) => kind === 'text' && label === '♯'),
    [['text', '♯', 105, 97], ['text', '♯', 105, 249]]);
  assert.equal(draw.marks.filter(([kind, width]) => kind === 'stroke' && width === 4).length, 2);
  const rests = draw.marks.filter(([kind, , y, w, h]) => kind === 'rect' && y === 241 && w === 18 && h === 5);
  assert.equal(rests.length, 2);
  assert.ok(rests[0][1] < 500 && rests[1][1] > 500);

  engine.beat = 6;
  draw(engine);
  assert.equal(draw.labels.filter((label) => label === '♯').length, 2);
});

test('written naturals cancel the key signature until the next bar', (t) => {
  const draw = setup(t);
  const engine = new PracticeEngine({ piece: {
    ...PIECES.minuet,
    events: [77, 77, 78, 78].map((midi, beat) => ({ beat, duration: 1, notes: [{ midi, hand: 'right' }] })),
  } });
  draw(engine);
  assert.deepEqual(draw.labels.filter((label) => ['♯', '♮'].includes(label)), ['♯', '♯', '♮', '♯']);
});

test('a sharp sits to the left of both heads in a down-stem second', (t) => {
  const draw = setup(t);
  const engine = new PracticeEngine({ piece: {
    ...PIECES.scale,
    events: [{ beat: 0, duration: 1, notes: [75, 76].map((midi) => ({ midi, hand: 'right' })) }],
  } });
  draw(engine);
  const heads = draw.marks.filter(([kind]) => kind === 'head');
  assert.equal(heads.length, 2);
  assert.ok(heads[1][1] < heads[0][1]);
  const [, , sharpRight] = draw.marks.find(([kind, label]) => kind === 'text' && label === '♯');
  assert.ok(draw.marks.some(([kind, label, align]) => kind === 'align' && label === '♯' && align === 'right'));
  assert.ok(sharpRight < Math.min(...heads.map(([, x, , radius]) => x - radius)));
});

test('Ode to Joy renders an augmentation dot for the dotted quarter', (t) => {
  const draw = setup(t);
  const engine = new PracticeEngine({ piece: PIECES.ode });
  engine.beat = 12;
  draw(engine);
  assert.equal(draw.marks.filter(([kind, , , r]) => kind === 'arc' && r === 2.3).length, 1);
});

test('the score names incorrect and correct piano keys and clears stale feedback', (t) => {
  const draw = setup(t);
  const engine = new PracticeEngine({ piece: PIECES.scale });
  engine.noteOn(61, 80, 100);
  draw(engine, 100);
  assert.ok(draw.labels.includes('Wrong note · C♯4'));
  assert.equal(engine.index, 0);
  engine.noteOn(60, 80, 250);
  draw(engine, 250);
  assert.ok(draw.labels.includes('Correct · C4'));
  assert.equal(engine.index, 1);
  draw(engine, 1150);
  assert.ok(!draw.labels.includes('Correct · C4'));
});

test('Rhythm Flow distinguishes an extra key press from an expired chord', (t) => {
  const draw = setup(t);
  const engine = new PracticeEngine({ piece: PIECES.cadence, mode: 'flow', bpm: 60 });
  engine.start(0);
  engine.noteOn(61, 80, 2000);
  draw(engine, 2000);
  assert.ok(draw.labels.includes('Extra note · C♯4'));
  assert.equal(engine.stats().misses, 1);
  engine.update(2200);
  draw(engine, 2200);
  assert.ok(draw.labels.includes('Missed 4 notes'));
});
test('Wait keeps two-measure pages, and an empty score shows completion', (t) => {
  const pageLabel = setup(t);
  const engine = new PracticeEngine({ piece: PIECES.ode });
  engine.beat = 4;
  assert.equal(pageLabel(engine), 'Measures 1–2');
  engine.beat = 8;
  assert.equal(pageLabel(engine), 'Measures 3–4');
  engine.reset({ mode: 'flow', piece: { ...PIECES.ode, events: [] } });
  assert.equal(pageLabel(engine), 'Complete');
});
