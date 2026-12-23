import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fitKeyboardPose, fitKeyboardTrace, KeyboardCalibration, KeyboardTraceCalibration, pickPressedFingertip,
} from '../src/keyboard-calibration.js';
import { pianoKey } from '../src/piano-layout.js';

function sample(midi, pose, depthOffset) {
  const key = pianoKey(midi);
  const z = (key.black ? -0.027 : 0) + (depthOffset ?? (key.black ? 0 : 0.035));
  const cos = Math.cos(pose.yaw), sin = Math.sin(pose.yaw);
  return {
    midi, position: { x: pose.x + key.x * cos + z * sin, y: pose.y + (key.black ? 0.01 : 0), z: pose.z - key.x * sin + z * cos },
  };
}

function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} vs ${expected}`);
}

test('recovers translation and yaw from widely spaced black and white keys', () => {
  for (const angle of [0, 37, -120, 180]) {
    const pose = { x: 0.34, y: 0.73, z: -1.2, yaw: angle * Math.PI / 180 };
    const fit = fitKeyboardPose([36, 49, 60, 78, 84].map((midi) => sample(midi, pose)));
    for (const axis of ['x', 'y', 'z']) near(fit[axis], pose[axis]);
    near(Math.cos(fit.yaw - pose.yaw), 1);
    near(fit.rmsError, 0);
  }
});

test('fits a slightly noisy keyboard pose and reports 3D RMS error', () => {
  const pose = { x: -0.1, y: 0.78, z: -0.9, yaw: -0.66 };
  const samples = [36, 48, 60, 72, 84].map((midi, i) => {
    const s = sample(midi, pose);
    s.position.x += [0.002, -0.003, 0.002, -0.003, 0.002][i];
    s.position.y += [0, -0.003, 0, 0.003, 0][i];
    return s;
  });
  const fit = fitKeyboardPose(samples);
  for (const axis of ['x', 'y', 'z']) near(fit[axis], pose[axis], 0.001);
  near(fit.yaw, pose.yaw, 0.002);
  near(fit.rmsError, Math.sqrt((3 * (0.002 * Math.cos(pose.yaw)) ** 2 + 2 * (0.003 * Math.cos(pose.yaw)) ** 2 + 2 * 0.003 ** 2) / 5), 0.0001);
});

test('front, middle and back contact on white and black keys all fit the same rail', () => {
  const pose = { x: 0.12, y: 0.74, z: -0.58, yaw: -1.2 };
  const calibration = new KeyboardCalibration();
  for (const midi of [36, 85, 60, 49, 72, 78, 84]) {
    const halfDepth = pianoKey(midi).black ? 0.039 : 0.065;
    for (const offset of [-halfDepth, 0, halfDepth]) {
      const point = sample(midi, pose, offset).position;
      assert.equal(calibration.capture(midi, [{ ...point, dy: -0.01 }]), 'accepted');
    }
  }
  const fit = calibration.fit;
  assert.equal(fit.inliers, 21);
  assert.equal(fit.rejectedCount, 0);
  assert.equal(fit.depthUncertain, false);
  for (const axis of ['x', 'y', 'z', 'yaw']) near(fit[axis], pose[axis], 0.0001);
  near(fit.rmsError, 0, 0.0001);
});

test('front-edge contacts retain a low surface RMS but warn about unresolved depth', () => {
  const pose = { x: 0, y: 0.74, z: -0.58, yaw: 0 };
  const white = [36, 48, 60, 72, 84, 96];
  const edges = (notes) => notes.map((midi) => sample(midi, pose, pianoKey(midi).black ? 0.039 : 0.065));
  const fit = fitKeyboardPose(edges(white));
  near(fit.z - pose.z, 0.030);
  near(fit.rmsError, 0);
  assert.equal(fit.depthUncertain, true);
  const mixed = fitKeyboardPose(edges([36, 48, 60, 61, 73, 85]));
  assert.ok(mixed.z - pose.z < 0.036);
  assert.ok(mixed.rmsError < 0.001);
  assert.equal(mixed.depthUncertain, true);
});

test('trace yaw follows the long edges despite approach and exit points at one end', () => {
  const edge = (z, count) => Array.from({ length: count }, (_, i) => ({
    x: -0.612 + i * 1.224 / (count - 1), y: 0.74, z: z + 0.001 * Math.sin(i),
  }));
  const path = [{ x: -0.612, y: 0.788, z: 0.078 }, { x: -0.612, y: 0.759, z: 0.070 },
    ...edge(-0.065, 35), ...edge(0.065, 43),
    { x: -0.611, y: 0.758, z: 0.070 }, { x: -0.617, y: 0.777, z: 0.082 }];
  const fit = fitKeyboardTrace(path, { x: 0, y: 1.2, z: 1 });
  near(fit.yaw, 0, Math.PI / 1800);
});

test('traces a jittered keyboard outline and orients it toward the viewer', () => {
  const pose = { x: 0.12, y: 0.74, z: -0.58, yaw: -2.6 };
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  const world = (x, z, y = 0) => ({
    x: pose.x + x * c + z * s, y: pose.y + y, z: pose.z - x * s + z * c,
  });
  const viewer = world(0, 1, 0.8);
  const trace = new KeyboardTraceCalibration();
  assert.equal(fitKeyboardTrace([], viewer), null);
  assert.equal(trace.capture(null, viewer), false);
  assert.equal(trace.capture(world(-0.612, 0.065), viewer), true);
  assert.equal(trace.capture(world(-0.609, 0.065), viewer), false);
  assert.equal(trace.fit, null);
  for (const side of [1, -1]) {
    for (let i = 0; i <= 40; i++) {
      assert.ok(trace.capture(world(side * (i / 40 - 0.5) * 1.224,
        side * 0.065 + 0.001 * Math.sin(i), 0.001 * Math.sin(i)), viewer) || i === 0);
    }
  }
  const fit = trace.fit;
  for (const axis of ['x', 'y', 'z']) near(fit[axis], pose[axis], 0.003);
  near(Math.cos(fit.yaw - pose.yaw), 1, 0.0001);
  near(fit.span, 1.224, 0.005);
  near(fit.depth, 0.13, 0.005);
  assert.equal(fit.pointCount, 82);
  assert.equal(fitKeyboardTrace([...trace.points, { x: NaN }], viewer), null);
  near(Math.cos(fitKeyboardTrace(trace.points, world(0, -1)).yaw - fit.yaw), -1, 0.0001);
});

test('lifting a fingertip to the Lock & pin panel does not change the traced pose', () => {
  const viewer = { x: 0, y: 1.2, z: 0 };
  const outline = [
    { x: -0.612, y: 0.74, z: -0.5 }, { x: 0.612, y: 0.74, z: -0.5 },
    { x: 0.612, y: 0.74, z: -0.63 }, { x: -0.612, y: 0.74, z: -0.63 },
  ];
  const lifted = [
    { x: -0.32, y: 0.94, z: -0.37 },
    { x: -0.21, y: 1.04, z: -0.26 },
    { x: -0.10, y: 1.14, z: -0.15 },
  ];
  const trace = new KeyboardTraceCalibration();
  for (const point of outline) assert.equal(trace.capture(point, viewer), true);
  const fit = trace.fit;
  assert.deepEqual(fitKeyboardTrace([...lifted, ...outline, ...lifted], viewer), fit);
  for (const point of lifted) assert.equal(trace.capture(point, viewer), false);
  assert.equal(trace.fit, fit);
  assert.deepEqual(trace.points, outline);
});

test('rejects empty, single-key, narrow, coincident, and invalid samples', () => {
  const pose = { x: 0, y: 0.7, z: -1, yaw: 0 };
  const a = sample(60, pose);
  assert.equal(fitKeyboardPose([]), null);
  assert.equal(fitKeyboardPose([a]), null);
  assert.equal(fitKeyboardPose([a, a]), null);
  assert.equal(fitKeyboardPose([a, sample(62, pose)]), null);
  assert.equal(fitKeyboardPose([a, { ...a, midi: 84 }]), null);
  assert.equal(fitKeyboardPose([a, { ...a, midi: 128 }]), null);
  assert.equal(fitKeyboardPose([a, { midi: 84, position: { ...a.position, x: NaN } }]), null);
});

test('uses the lowest valid tracked fingertip and returns null if none are tracked', () => {
  const low = { x: 0.2, y: 0.72, z: -0.8 };
  const high = { x: 0.3, y: 0.79, z: -1.1 };
  assert.equal(pickPressedFingertip([high, low, { ...low, y: NaN }, null]), low);
  assert.equal(pickPressedFingertip([low, high]), low);
  assert.equal(pickPressedFingertip([]), null);
  assert.equal(pickPressedFingertip([null, { y: 0 }]), null);
});

test('prefers the strongest strike to either a resting hand or a lower neighbor', () => {
  const playing = { x: 0.2, y: 0.74, z: -0.8, dy: -0.03 };
  const resting = { x: 0.3, y: 0.59, z: -0.9, dy: 0 };
  const neighbor = { x: 0.22, y: 0.73, z: -0.8, dy: -0.005 };
  const jitter = { ...playing, dy: -0.003 };
  assert.equal(pickPressedFingertip([resting, neighbor, playing]), playing);
  assert.equal(pickPressedFingertip([resting, jitter]), null);
  assert.equal(pickPressedFingertip([resting, { ...playing, dy: undefined }]), null);
  const lowerStrike = { ...neighbor, dy: playing.dy };
  assert.equal(pickPressedFingertip([playing, lowerStrike]), lowerStrike);
});

test('a single corrupted sample is excluded when the remaining keys give a tighter fit', () => {
  const pose = { x: 0.12, y: 0.74, z: -0.58, yaw: 18 * Math.PI / 180 };
  const samples = [36, 48, 60, 72, 84].map((midi) => sample(midi, pose));
  samples[2].position = { x: 0.17, y: 0.59, z: -0.41 };
  const fit = fitKeyboardPose(samples);
  assert.equal(fit.inliers, 4);
  assert.equal(fit.rejectedCount, 1);
  for (const axis of ['x', 'y', 'z', 'yaw']) near(fit[axis], pose[axis]);
  near(fit.rmsError, 0);
  for (const set of [samples.slice(0, 3), [samples[0], sample(40, pose), sample(42, pose), samples[2]]]) {
    assert.equal(fitKeyboardPose(set).rejectedCount, 0);
  }
});

test('fits multiple outliers using a majority of widely spread measurements', () => {
  const pose = { x: 0.12, y: 0.74, z: -0.58, yaw: 18 * Math.PI / 180 };
  const samples = [48, 54, 60, 67, 73, 82, 96].map((midi) => sample(midi, pose));
  samples[0].position.y -= 0.15;
  samples[5].position.x += 0.19;
  const fit = fitKeyboardPose(samples);
  assert.equal(fit.inliers, 5);
  assert.equal(fit.rejectedCount, 2);
  for (const axis of ['x', 'y', 'z', 'yaw']) near(fit[axis], pose[axis]);
  near(fit.rmsError, 0);
});

test('accepts any note and keeps widely spaced measurements after many local presses', () => {
  const calibration = new KeyboardCalibration();
  const pose = { x: 0, y: 0.75, z: -1.1, yaw: 0.2 };
  const strike = (midi) => [{ ...sample(midi, pose).position, dy: -0.008 }];
  assert.equal(calibration.capture(128, strike(72)), 'invalid-note');
  assert.equal(calibration.capture(72, []), 'no-fingertip');
  assert.equal(calibration.sampleCount, 0);
  assert.equal(calibration.capture(72, strike(72)), 'accepted');
  assert.equal(calibration.capture(73, strike(73)), 'accepted');
  assert.equal(calibration.sampleCount, 2);
  assert.equal(calibration.fit, null);
  assert.equal(calibration.capture(37, strike(37)), 'accepted');
  near(calibration.fit.rmsError, 0);
  for (let i = 0; i < 60; i++) {
    assert.equal(calibration.capture(73, strike(73)), 'accepted');
    near(calibration.fit.rmsError, 0);
    near(calibration.fit.yaw, pose.yaw);
  }
  assert.equal(calibration.sampleCount, 63);
  assert.equal(calibration.fit.inliers, 63);
  assert.equal(calibration.capture(48, strike(48)), 'accepted');
  near(calibration.fit.rmsError, 0);
});

test('bounds the outlier search for a long calibration session', () => {
  const pose = { x: 0.12, y: 0.74, z: -0.58, yaw: 0.314 };
  const samples = Array.from({ length: 500 }, (_, i) => {
    const midi = 21 + i * 23 % 88;
    const halfDepth = pianoKey(midi).black ? 0.039 : 0.065;
    const measurement = sample(midi, pose, 0.92 * halfDepth * Math.sin(i * 0.7));
    measurement.position.x += 0.003 * Math.sin(i);
    measurement.position.y += 0.003 * Math.sin(i * 7) - (i % 20 === 0 ? 0.15 : 0);
    measurement.position.z += 0.003 * Math.cos(i * 3);
    return measurement;
  });
  const times = Array.from({ length: 3 }, () => {
    const start = performance.now();
    const fit = fitKeyboardPose(samples);
    const elapsed = performance.now() - start;
    assert.equal(fit.inliers, 475);
    assert.equal(fit.rejectedCount, 25);
    for (const axis of ['x', 'y', 'z']) near(fit[axis], pose[axis], 0.001);
    near(fit.yaw, pose.yaw, 0.004);
    assert.ok(fit.rmsError < 0.004);
    return elapsed;
  }).sort((a, b) => a - b);
  assert.ok(times[1] < 50, `median 500-sample refit took ${times[1]} ms`);
});

test('keeps the last valid pose if later measurements make the fit degenerate', () => {
  const calibration = new KeyboardCalibration();
  const pose = { x: 0, y: 0.75, z: -1.1, yaw: 0 };
  const strike = (midi) => [{ ...sample(midi, pose).position, dy: -0.008 }];
  calibration.capture(60, strike(60));
  calibration.capture(72, strike(72));
  calibration.capture(60, strike(72));
  const lastFit = calibration.fit;
  assert.equal(calibration.capture(72, strike(60)), 'accepted');
  assert.equal(calibration.sampleCount, 4);
  assert.equal(calibration.fit, lastFit);
});

test('uses the nearest downward strike to the predicted key instead of the fastest or lowest finger', () => {
  const pose = { x: 0, y: 0.75, z: -1.1, yaw: 0.2 };
  const calibration = new KeyboardCalibration();
  for (const midi of [36, 84]) calibration.capture(midi, [{ ...sample(midi, pose).position, dy: -0.02 }]);
  const predicted = sample(61, pose).position;
  const stationary = { ...predicted, dy: 0 };
  const right = { ...predicted, dy: -0.008 };
  const other = { ...right, x: right.x + 0.08, y: right.y - 0.03, dy: -0.03 };
  const tooFar = { ...other, x: right.x + 0.26 };
  const weakerFar = { ...tooFar, x: right.x + 0.255, dy: -0.01 };
  assert.equal(pickPressedFingertip([stationary, other, right], predicted), right);
  assert.equal(pickPressedFingertip([stationary, tooFar, weakerFar], predicted), tooFar);
  assert.equal(calibration.capture(61, [stationary, other, right]), 'accepted');
  near(calibration.fit.rmsError, 0);
  assert.equal(calibration.capture(61, [stationary]), 'no-fingertip');
  assert.equal(calibration.sampleCount, 3);
});

test('accepts a distant strike to correct a misangled two-note fit', () => {
  const calibration = new KeyboardCalibration();
  const pose = { x: 0, y: 0.75, z: -1.1, yaw: 0 };
  const strike = (midi, placement = pose) => ({ ...sample(midi, placement).position, dy: -0.008 });
  const wrongPose = { ...pose, yaw: Math.PI / 2 };
  calibration.capture(60, [strike(60, wrongPose)]);
  calibration.capture(72, [strike(72, wrongPose)]);
  near(calibration.fit.yaw, wrongPose.yaw);
  const distantStrike = strike(96);
  const predicted = strike(96, calibration.fit);
  assert.ok(Math.hypot(distantStrike.x - predicted.x, distantStrike.z - predicted.z) > 0.25);
  assert.equal(calibration.capture(96, [distantStrike]), 'accepted');
  assert.ok(Math.abs(calibration.fit.yaw) < Math.PI / 4);
  assert.equal(calibration.sampleCount, 3);
});
