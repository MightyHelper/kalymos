import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PIECES } from '../src/music.js';
import { PracticeEngine } from '../src/practice-engine.js';
import {
  alignmentTarget, fingertipStrike, isHandInPlayZone, movingFingertip, PANEL_POSITION, panelRows,
  selectIntent, xrSessionOptions,
} from '../src/xr-interaction.js';
import { observeXRSession } from '../src/xr-session.js';

const points = [
  { x: 0.201, y: -0.022, z: 0.359 },
  { x: 0.169, y: 0.173, z: 0.135 },
  { x: 0.767, y: -0.063, z: 0.119 },
  { x: 0, y: 0, z: 0.1 },
];
const target = { x: 0, y: 0.7, z: -1, yaw: 0.3 };

test('the reported playing poses block both panel and alignment pinches', () => {
  for (const wrist of points) {
    assert.equal(isHandInPlayZone(wrist), true);
    assert.equal(selectIntent({ blocked: true, panel: { action: 'play' }, target }), null);
    assert.equal(selectIntent({ blocked: true, target }), null);
  }
  assert.equal(isHandInPlayZone({ x: 0.1, y: 0.5, z: 0.35 }), false);
  assert.equal(isHandInPlayZone({ x: 0, y: 0, z: 0.49 }), false);
  assert.equal(isHandInPlayZone(null), false);
});

test('panel button, panel gap and alignment plane have distinct aiming targets', () => {
  assert.deepEqual(selectIntent({ panel: { action: 'lock' }, target }), { action: 'lock' });
  assert.equal(selectIntent({ panel: {}, target }), null);
  assert.deepEqual(selectIntent({ target }), { target });
  assert.equal(selectIntent({}), null);
});

test('alignment reticle and placement use current rig height and face the viewer', () => {
  const origin = { x: 0.2, y: 1.3, z: 0 };
  const direction = { x: 0, y: -0.6, z: -0.8 };
  const viewer = { x: 1, y: 1.6, z: 0.8 };
  const hit = alignmentTarget(origin, direction, 0.7, viewer);
  assert.ok(Math.abs(hit.z + 0.8) < 1e-12);
  assert.equal(hit.y, 0.7);
  assert.ok(Math.abs(hit.yaw - Math.atan2(0.8, 1.6)) < 1e-12);
  assert.equal(alignmentTarget(origin, { ...direction, y: 0 }, 0.7, viewer), null);
  assert.equal(alignmentTarget(origin, direction, 1.5, viewer), null);
});

test('the forward panel offers hand-accessible AR practice and alignment controls', () => {
  assert.ok(Math.abs(Math.atan2(PANEL_POSITION.x, 0.67 - PANEL_POSITION.z)) < Math.PI / 9);
  assert.ok(PANEL_POSITION.y > 0.7);
  const actions = panelRows(true, false).flat();
  for (const action of ['play', 'restart', 'exit', 'piece', 'mode', 'slower', 'faster', 'notation', 'align']) {
    assert.ok(actions.includes(action), action);
  }
  assert.ok(panelRows(true, true).flat().includes('lock'));
  assert.ok(panelRows(true, true).flat().includes('exit'));
  assert.deepEqual(panelRows(true, true)[0], ['calibrate', 'trace-calibration']);
  assert.ok(panelRows(true, true, 'play').flat().includes('reset-calibration'));
  assert.deepEqual(panelRows(true, true, 'trace')[0], ['trace-calibration', 'reset-trace']);
  assert.ok(!panelRows(true, true).flat().includes('reset-calibration'));
  assert.ok(!actions.includes('calibrate'));
  assert.ok(!panelRows(false, true).flat().includes('step'));
  assert.ok(!panelRows(false, false).flat().includes('exit'));
  const css = readFileSync(new URL('../sight-reading.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.hud:xr-overlay {'));
  assert.ok(!css.includes('.hud:dom-overlay'));
});

test('retains the strike contact after the fingertip lifts and ignores stationary tips', () => {
  const points = [
    { x: 0, y: 0.79, z: -0.7, at: 0 },
    { x: 0, y: 0.76, z: -0.7, at: 30 },
    { x: 0.01, y: 0.74, z: -0.71, at: 50 },
    { x: 0.02, y: 0.79, z: -0.69, at: 110 },
  ];
  const strike = fingertipStrike(points);
  assert.equal(strike.at, 50);
  assert.equal(strike.x, 0.01);
  assert.ok(strike.dy < -0.049);
  assert.equal(fingertipStrike([points[0]]).dy, 0);
  assert.equal(fingertipStrike([]), null);
  const resting = { motion: 0, index: true };
  const index = { motion: 0.01, index: true };
  const middle = { motion: 0.02, index: false };
  assert.equal(movingFingertip([resting, middle]), middle);
  assert.equal(movingFingertip([middle, index]), index);
  assert.equal(movingFingertip([resting]), undefined);
});

test('obscured XR freezes Flow without scoring an elapsed-time miss or auto-resuming', () => {
  const engine = new PracticeEngine({ piece: PIECES.scale, mode: 'flow', bpm: 60 });
  engine.start(0);
  engine.update(1950);
  const beat = engine.beat;
  const session = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  let now = 1950;
  observeXRSession(new EventTarget(), {
    restorePreview() {}, onEnd() {},
    onVisibility: (interrupted) => engine.setXRState(true, interrupted, now),
  })(session);
  const visibility = (value, time) => {
    now = time;
    session.visibilityState = value;
    session.dispatchEvent(new Event('visibilitychange'));
  };
  assert.equal(engine.paused, null);
  visibility('visible-blurred', 2500);
  engine.update(5000);
  visibility('visible', 5000);
  assert.equal(engine.beat, beat);
  assert.equal(engine.misses, 0);
  assert.equal(engine.paused, 2500);
  engine.start(5000);
  visibility('hidden', 7000);
  assert.equal(engine.misses, 0);
  assert.equal(engine.paused, 7000);
});

test('XR requests optional placement, hands and overlay without environment depth sensing', () => {
  const hud = {};
  const options = xrSessionOptions(hud);
  assert.deepEqual(options.optionalFeatures, ['anchors', 'local-floor', 'hand-tracking', 'dom-overlay']);
  assert.ok(!options.requiredFeatures?.includes('depth-sensing'));
  assert.ok(!Object.hasOwn(options, 'depthSensing'));
  assert.equal(options.domOverlay.root, hud);
});
