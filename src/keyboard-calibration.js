import { BLACK_KEY_Z, pianoKey } from './piano-layout.js';

const MAX_SAMPLES = 40;
const MIN_STRIKE_METERS = 0.004;
const MIN_SPAN_METERS = 0.15;
const OUTLIER_DISTANCE_METERS = 0.025;
const KEY_MATCH_RADIUS_METERS = 0.25;

const validPosition = (point) => point &&
  Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);

export function pickPressedFingertip(fingertips, predicted) {
  let lowest = null;
  let strike = null;
  let hasMotion = false;
  let nearest = KEY_MATCH_RADIUS_METERS ** 2;
  for (const point of fingertips) {
    if (!validPosition(point)) continue;
    if (!lowest || point.y < lowest.y) lowest = point;
    if (!Number.isFinite(point.dy)) continue;
    hasMotion = true;
    if (point.dy > -MIN_STRIKE_METERS) continue;
    if (predicted) {
      const distance = distanceSquared(point, predicted);
      if (distance <= nearest) {
        nearest = distance;
        strike = point;
      }
    } else if (!strike || point.dy < strike.dy || (point.dy === strike.dy && point.y < strike.y)) {
      strike = point;
    }
  }
  return hasMotion || predicted ? strike : lowest;
}

function distanceSquared(a, b) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}

function worldPosition({ x, y, z, yaw }, local) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return { x: x + local.x * cos + local.z * sin, y, z: z - local.x * sin + local.z * cos };
}

function keyPosition(key) {
  return { x: key.x, z: key.black ? BLACK_KEY_Z : 0 };
}

function residualSquared(fit, point) {
  return distanceSquared(worldPosition(fit, point), point.position);
}

function leastSquaresFit(points) {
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
  if (maxX - minX < MIN_SPAN_METERS) return null;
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
    points.push({ ...keyPosition(key), position });
  }
  const fit = leastSquaresFit(points);
  const withinFit = (pose, point) => residualSquared(pose, point) <= OUTLIER_DISTANCE_METERS ** 2;
  if (points.length < 4 || (fit && points.every((point) => withinFit(fit, point)))) return fit;

  const minInliers = Math.max(3, Math.floor(points.length / 2) + 1);
  let best = null;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const seed = leastSquaresFit([points[i], points[j]]);
      if (!seed) continue;
      let inliers = points.filter((point) => withinFit(seed, point));
      while (inliers.length >= minInliers) {
        const candidate = leastSquaresFit(inliers);
        if (!candidate) break;
        const refined = inliers.filter((point) => withinFit(candidate, point));
        if (refined.length < inliers.length) {
          inliers = refined;
          continue;
        }
        if (inliers.length < points.length && (!fit || candidate.rmsError < fit.rmsError / 2) &&
            (!best || candidate.inliers > best.inliers ||
              (candidate.inliers === best.inliers && candidate.rmsError < best.rmsError))) {
          best = { ...candidate, rejectedCount: points.length - candidate.inliers };
        }
        break;
      }
    }
  }
  return best ?? fit;
}

export class KeyboardCalibration {
  #samples = [];
  fit = null;

  get sampleCount() { return this.#samples.length; }

  capture(midi, fingertips) {
    const key = pianoKey(midi);
    if (!key) return 'invalid-note';
    const position = pickPressedFingertip(fingertips, this.fit && worldPosition(this.fit, keyPosition(key)));
    if (!position) return 'no-fingertip';
    const { x, y, z } = position;
    this.#samples.push({ midi, position: { x, y, z } });
    if (this.#samples.length > MAX_SAMPLES) this.#samples.shift();
    this.fit = fitKeyboardPose(this.#samples);
    return 'accepted';
  }
}
