import assert from 'node:assert/strict';
import test from 'node:test';
import { PIECES } from '../src/music.js';
import { PracticeEngine } from '../src/practice-engine.js';
import { createStaffCanvas, positionStaffPlayhead, STAFF_HEIGHT, STAFF_WIDTH } from '../src/staff-renderer.js';

function setup(t) {
  const labels = [];
  const context = new Proxy({ fillText: (text) => labels.push(String(text)) }, {
    get: (target, key) => target[key] ?? (() => {}),
  });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { delete globalThis.document; });
  const staff = createStaffCanvas();
  let label;
  return (engine) => {
    labels.length = 0;
    if (staff.draw(engine, 0)) label = labels.find((text) => text.startsWith('Measures') || text === 'Complete');
    return label;
  };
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
