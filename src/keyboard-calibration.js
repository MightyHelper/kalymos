import { pianoKey } from './piano-layout.js';

export const CALIBRATION_NOTES = Object.freeze([36, 48, 60, 72, 84]);
const MAX_AUTO_LOCK_ERROR_METERS = 0.08;

const validPosition = (point) => point &&
  Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);

export function pickPressedFingertip(fingertips) {
  let lowest = null;
  for (const point of fingertips) {
    if (validPosition(point) && (!lowest || point.y < lowest.y)) lowest = point;
  }
  return lowest;
}

export function fitKeyboardPose(samples) {
  if (samples.length < 2) return null;
  const points = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let meanX = 0, meanZ = 0, meanWorldX = 0, meanWorldY = 0, meanWorldZ = 0;
  for (const { midi, position } of samples) {
    const key = pianoKey(midi);
    if (!key || !validPosition(position)) return null;
    const z = key.black ? -0.045 : 0;
    points.push({ x: key.x, z, position });
    minX = Math.min(minX, key.x);
    maxX = Math.max(maxX, key.x);
    meanX += key.x;
    meanZ += z;
    meanWorldX += position.x;
    meanWorldY += position.y;
    meanWorldZ += position.z;
  }
  if (maxX - minX < 0.15) return null;
  const n = points.length;
  meanX /= n;
  meanZ /= n;
  meanWorldX /= n;
  meanWorldY /= n;
  meanWorldZ /= n;
  let cosNum = 0, sinNum = 0;
  for (const { x, z, position } of points) {
    const dx = x - meanX, dz = z - meanZ;
    const dX = position.x - meanWorldX, dZ = position.z - meanWorldZ;
    cosNum += dx * dX + dz * dZ;
    sinNum += dz * dX - dx * dZ;
  }
  if (Math.hypot(cosNum, sinNum) < 1e-9) return null;
  const yaw = Math.atan2(sinNum, cosNum);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const x = meanWorldX - (meanX * cos + meanZ * sin);
  const y = meanWorldY;
  const z = meanWorldZ - (-meanX * sin + meanZ * cos);
  const error = points.reduce((sum, point) => sum +
    (x + point.x * cos + point.z * sin - point.position.x) ** 2 +
    (y - point.position.y) ** 2 +
    (z - point.x * sin + point.z * cos - point.position.z) ** 2, 0);
  return { x, y, z, yaw, rmsError: Math.sqrt(error / n) };
}

export class KeyboardCalibration {
  #samples = [];
  fit = null;

  get index() { return this.#samples.length; }
  get note() { return CALIBRATION_NOTES[this.index]; }
  get complete() { return this.index === CALIBRATION_NOTES.length; }
  get shouldAutoLock() { return this.complete && this.fit.rmsError <= MAX_AUTO_LOCK_ERROR_METERS; }

  capture(midi, position) {
    if (this.complete || midi !== this.note) return 'wrong-note';
    if (!validPosition(position)) return 'no-fingertip';
    const sample = { midi, position: { x: position.x, y: position.y, z: position.z } };
    const fit = fitKeyboardPose([...this.#samples, sample]);
    if (this.index > 0 && !fit) return 'no-fit';
    this.#samples.push(sample);
    this.fit = fit;
    return 'accepted';
  }
}
