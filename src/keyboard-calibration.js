import { pianoKey } from './piano-layout.js';

export const CALIBRATION_NOTES = Object.freeze([36, 48, 60, 72, 84]);
const MAX_AUTO_LOCK_ERROR_METERS = 0.015;
const MIN_STRIKE_METERS = 0.004;
const OUTLIER_DISTANCE_METERS = 0.025;

const validPosition = (point) => point &&
  Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);

export function pickPressedFingertip(fingertips) {
  let lowest = null;
  let strike = null;
  let hasMotion = false;
  for (const point of fingertips) {
    if (!validPosition(point)) continue;
    if (!lowest || point.y < lowest.y) lowest = point;
    if (!Number.isFinite(point.dy)) continue;
    hasMotion = true;
    if (point.dy <= -MIN_STRIKE_METERS && (!strike || point.dy < strike.dy ||
        (point.dy === strike.dy && point.y < strike.y))) strike = point;
  }
  return hasMotion ? strike : lowest;
}

function residualSquared({ x, y, z, yaw }, point) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return (x + point.x * cos + point.z * sin - point.position.x) ** 2 +
    (y - point.position.y) ** 2 +
    (z - point.x * sin + point.z * cos - point.position.z) ** 2;
}

function leastSquaresFit(points, minSpan) {
  let minX = Infinity;
  let maxX = -Infinity;
  let meanX = 0, meanZ = 0, meanWorldX = 0, meanWorldY = 0, meanWorldZ = 0;
  for (const { x, z, position } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    meanX += x;
    meanZ += z;
    meanWorldX += position.x;
    meanWorldY += position.y;
    meanWorldZ += position.z;
  }
  if (maxX - minX < minSpan) return null;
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
  const pose = { x, y, z, yaw };
  const error = points.reduce((sum, point) => sum + residualSquared(pose, point), 0);
  return { ...pose, rmsError: Math.sqrt(error / n), inliers: n, rejectedCount: 0 };
}

export function fitKeyboardPose(samples) {
  if (samples.length < 2) return null;
  const points = [];
  for (const { midi, position } of samples) {
    const key = pianoKey(midi);
    if (!key || !validPosition(position)) return null;
    points.push({ x: key.x, z: key.black ? -0.045 : 0, position });
  }
  const fit = leastSquaresFit(points, 0.15);
  if (points.length < 4) return fit;

  let best = fit;
  for (let i = 0; i < points.length; i++) {
    const candidate = leastSquaresFit(points.filter((_, j) => j !== i), 0.25);
    if (!candidate || (fit && candidate.rmsError >= fit.rmsError / 2) ||
        (best && candidate.rmsError >= best.rmsError) ||
        residualSquared(candidate, points[i]) <= OUTLIER_DISTANCE_METERS ** 2) continue;
    best = { ...candidate, rejectedCount: 1 };
  }
  return best;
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
