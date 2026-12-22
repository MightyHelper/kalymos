import { BLACK_KEY_Z, pianoKey } from './piano-layout.js';

const MIN_STRIKE_METERS = 0.004;
const MIN_SPAN_METERS = 0.15;
const OUTLIER_DISTANCE_METERS = 0.025;
const KEY_MATCH_RADIUS_METERS = 0.25;
const MAX_SEED_POINTS = 12;

const validPosition = (point) => point &&
  Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);

export function pickPressedFingertip(fingertips, predicted) {
  let lowest = null;
  let strike = null;
  let nearestStrike = null;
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
        nearestStrike = point;
      }
    }
    if (!strike || point.dy < strike.dy || (point.dy === strike.dy && point.y < strike.y)) {
      strike = point;
    }
  }
  return hasMotion || predicted ? nearestStrike ?? strike : lowest;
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

function makeResidual({ x, y, z, yaw }) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return (point) => (x + point.x * cos + point.z * sin - point.position.x) ** 2 +
    (y - point.position.y) ** 2 + (z - point.x * sin + point.z * cos - point.position.z) ** 2;
}

function makeInlierTest(fit) {
  const residual = makeResidual(fit);
  return (point) => residual(point) <= OUTLIER_DISTANCE_METERS ** 2;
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
  const residual = makeResidual(pose);
  const error = points.reduce((sum, point) => sum + residual(point), 0);
  return { ...pose, rmsError: Math.sqrt(error / n), inliers: n, rejectedCount: 0 };
}

function seedPoints(points) {
  if (points.length <= MAX_SEED_POINTS) return points;
  const ordered = [...points].sort((a, b) => a.x - b.x);
  return Array.from({ length: MAX_SEED_POINTS }, (_, i) =>
    ordered[Math.round(i * (ordered.length - 1) / (MAX_SEED_POINTS - 1))]);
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
  if (points.length < 4 || (fit && points.every(makeInlierTest(fit)))) return fit;

  const minInliers = Math.max(3, Math.floor(points.length / 2) + 1);
  let best = null;
  let bestInliers = [];
  const seeds = seedPoints(points);
  for (let i = 0; i < seeds.length; i++) {
    for (let j = i + 1; j < seeds.length; j++) {
      const seed = leastSquaresFit([seeds[i], seeds[j]]);
      if (!seed) continue;
      let inliers = points.filter(makeInlierTest(seed));
      while (inliers.length >= Math.max(minInliers, bestInliers.length)) {
        if (inliers.length === bestInliers.length && inliers.every((point, i) => point === bestInliers[i])) break;
        const candidate = leastSquaresFit(inliers);
        if (!candidate) break;
        const refined = inliers.filter(makeInlierTest(candidate));
        if (refined.length < inliers.length) {
          inliers = refined;
          continue;
        }
        if (inliers.length < points.length && (!fit || candidate.rmsError < fit.rmsError / 2) &&
            (!best || candidate.inliers > best.inliers ||
              (candidate.inliers === best.inliers && candidate.rmsError < best.rmsError))) {
          best = { ...candidate, rejectedCount: points.length - candidate.inliers };
          bestInliers = inliers;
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
    this.fit = fitKeyboardPose(this.#samples) ?? this.fit;
    return 'accepted';
  }
}
