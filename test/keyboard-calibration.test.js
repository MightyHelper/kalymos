import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CALIBRATION_NOTES, fitKeyboardPose, KeyboardCalibration, pickPressedFingertip,
} from '../src/keyboard-calibration.js';
import { pianoKey } from '../src/piano-layout.js';

function sample(midi, pose) {
  const key = pianoKey(midi);
  const z = key.black ? -0.045 : 0;
  const cos = Math.cos(pose.yaw), sin = Math.sin(pose.yaw);
  return {
    midi, position: { x: pose.x + key.x * cos + z * sin, y: pose.y, z: pose.z - key.x * sin + z * cos },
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
  for (const axis of ['x', 'y', 'z', 'yaw']) near(fit[axis], pose[axis]);
  near(fit.rmsError, Math.sqrt((3 * 0.002 ** 2 + 4 * 0.003 ** 2) / 5));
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
  const samples = CALIBRATION_NOTES.map((midi) => sample(midi, pose));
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

test('collects prompted notes in order, previews after two, and completes after five', () => {
  const calibration = new KeyboardCalibration();
  const pose = { x: 0, y: 0.75, z: -1.1, yaw: 0.2 };
  assert.equal(calibration.capture(60, sample(60, pose).position), 'wrong-note');
  assert.equal(calibration.capture(36, null), 'no-fingertip');
  assert.equal(calibration.index, 0);
  CALIBRATION_NOTES.forEach((midi, index) => {
    assert.equal(calibration.note, midi);
    const { position } = sample(midi, pose);
    if (index === 1) {
      assert.equal(calibration.capture(midi, sample(36, pose).position), 'no-fit');
      assert.equal(calibration.note, midi);
    }
    assert.equal(calibration.capture(midi, position), 'accepted');
    if (index === 0) assert.equal(calibration.fit, null);
    else near(calibration.fit.rmsError, 0);
  });
  assert.equal(calibration.complete, true);
  assert.equal(calibration.shouldAutoLock, true);
  assert.equal(calibration.note, undefined);
  assert.equal(calibration.capture(84, sample(84, pose).position), 'wrong-note');
});

test('auto-lock requires five notes and at most 15 mm of RMS error', () => {
  const pose = { x: 0, y: 0.75, z: -1.1, yaw: 0.2 };
  for (const [rms, locks] of [[0.014, true], [0.02, false]]) {
    const calibration = new KeyboardCalibration();
    CALIBRATION_NOTES.forEach((midi, index) => {
      const { position } = sample(midi, pose);
      position.y += (index % 2 ? 1 : -1) * rms / Math.sqrt(0.96);
      assert.equal(calibration.capture(midi, position), 'accepted');
      if (index < 4) assert.equal(calibration.shouldAutoLock, false);
    });
    assert.equal(calibration.complete, true);
    assert.equal(calibration.fit.rejectedCount, 0);
    near(calibration.fit.rmsError, rms);
    assert.equal(calibration.shouldAutoLock, locks);
  }
});
