import assert from 'node:assert/strict';
import test from 'node:test';
import { PIECES } from '../src/music.js';
import { PracticeEngine } from '../src/practice-engine.js';
import { createStaffCanvas } from '../src/staff-renderer.js';

function setup(t) {
  const labels = [];
  const context = new Proxy({ fillText: (text) => labels.push(String(text)) }, {
    get: (target, key) => target[key] ?? (() => {}),
  });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { delete globalThis.document; });
  const staff = createStaffCanvas();
  return (engine) => {
    labels.length = 0;
    staff.draw(engine, 0);
    return labels.find((text) => text.startsWith('Measures') || text === 'Complete');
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
