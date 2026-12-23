import { BLACK_KEY_Z, pianoKey } from './piano-layout.js';

const MIN_STRIKE_METERS = 0.004;
const MIN_SPAN_METERS = 0.15;
const OUTLIER_DISTANCE_METERS = 0.025;
const KEY_MATCH_RADIUS_METERS = 0.25;
const MAX_SEED_POINTS = 12;
const DEPTH_CENTER_WEIGHT = 0.04;
const WHITE_KEY_PLAYING_Z = 0.035;
const MAX_UNCHECKED_DEPTH_METERS = 0.015;
const MIN_TRACE_STEP_METERS = 0.01;
const MIN_TRACE_SPAN_METERS = 0.25;
const MAX_TRACE_LIFT_METERS = 0.06;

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
  return { x: x + local.x * cos + local.z * sin, y: y + local.y, z: z - local.x * sin + local.z * cos };
}

function keyPosition(key, whiteZ = WHITE_KEY_PLAYING_Z) {
  const surfaceCenter = key.black ? BLACK_KEY_Z : 0;
  const halfDepth = key.black ? 0.039 : 0.065;
  return { black: key.black, x: key.x, y: key.black ? 0.01 : 0, z: key.black ? BLACK_KEY_Z : whiteZ,
    zMin: surfaceCenter - halfDepth, zMax: surfaceCenter + halfDepth };
}

function depthError(z, { zMin, zMax }) {
  return z < zMin ? z - zMin : z > zMax ? z - zMax : 0;
}

function makeResidual({ x, y, z, yaw }) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return (point) => {
    const dx = point.position.x - x, dz = point.position.z - z;
    return (dx * cos - dz * sin - point.x) ** 2 + (point.position.y - y - point.y) ** 2 +
      depthError(dx * sin + dz * cos, point) ** 2;
  };
}

function makeInlierTest(fit) {
  const residual = makeResidual(fit);
  return (point) => residual(point) <= OUTLIER_DISTANCE_METERS ** 2;
}

function leastSquaresFit(points, refine = true, whiteZ = 0) {
  let minX = Infinity;
  let maxX = -Infinity;
  let meanX = 0, meanZ = 0, meanWorldX = 0, meanWorldY = 0, meanWorldZ = 0;
  const nominalDepth = (point) => point.black ? point.z : whiteZ;
  for (const point of points) {
    const { x, y, position } = point;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    meanX += x;
    meanZ += nominalDepth(point);
    meanWorldX += position.x;
    meanWorldY += position.y - y;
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
  for (const point of points) {
    const { x, position } = point;
    const dx = x - meanX, dz = nominalDepth(point) - meanZ;
    const dX = position.x - meanWorldX, dZ = position.z - meanWorldZ;
    cosNum += dx * dX + dz * dZ;
    sinNum += dz * dX - dx * dZ;
  }
  if (Math.hypot(cosNum, sinNum) < 1e-9) return null;
  let yaw = Math.atan2(sinNum, cosNum);
  let depthOffset = -meanZ;
  if (refine) {
    // Eliminate the lateral offset using the centroids, then jointly refine yaw and depth.
    for (let i = 0; i < 15; i++) {
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      let yawGradient = 0, depthGradient = 0, yawWeight = 0, mixed = 0, depthWeight = 0;
      for (const point of points) {
        const dx = point.position.x - meanWorldX, dz = point.position.z - meanWorldZ;
        const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
        const surface = depthError(lz - depthOffset, point);
        const centered = lz - depthOffset - nominalDepth(point);
        const weight = DEPTH_CENTER_WEIGHT + (surface !== 0 ? 1 : 0);
        const gradient = surface + DEPTH_CENTER_WEIGHT * centered;
        yawGradient += -(lx + meanX - point.x) * lz + gradient * lx;
        depthGradient -= gradient;
        yawWeight += lz * lz + weight * lx * lx;
        mixed -= weight * lx;
        depthWeight += weight;
      }
      const determinant = yawWeight * depthWeight - mixed * mixed;
      if (determinant <= 1e-12) break;
      const turn = (depthGradient * mixed - yawGradient * depthWeight) / determinant;
      const move = (yawGradient * mixed - depthGradient * yawWeight) / determinant;
      const scale = Math.max(1, Math.abs(turn) / 0.25);
      yaw += turn / scale;
      depthOffset += move / scale;
      if (Math.abs(turn) + Math.abs(move) < 1e-10) break;
    }
  }
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const x = meanWorldX - meanX * cos + depthOffset * sin;
  const y = meanWorldY;
  const z = meanWorldZ + meanX * sin + depthOffset * cos;
  const pose = { x, y, z, yaw };
  const residual = makeResidual(pose);
  const error = points.reduce((sum, point) => sum + residual(point), 0);
  return { ...pose, rmsError: Math.sqrt(error / n), inliers: n, rejectedCount: 0 };
}

function depthRange(fit, points) {
  const cos = Math.cos(fit.yaw), sin = Math.sin(fit.yaw);
  let minShift = -Infinity, maxShift = Infinity;
  for (const { position, zMin, zMax } of points) {
    const depth = (position.x - fit.x) * sin + (position.z - fit.z) * cos;
    minShift = Math.max(minShift, depth - zMax);
    maxShift = Math.min(maxShift, depth - zMin);
  }
  return { minShift, maxShift };
}

function fitPlayPoints(points) {
  const fit = leastSquaresFit(points);
  if (!fit) return null;
  const { minShift, maxShift } = depthRange(fit, points);
  // Use the playing-depth prior only where the measured surfaces leave room for it.
  return maxShift - minShift > 2 * MAX_UNCHECKED_DEPTH_METERS ?
    leastSquaresFit(points, true, WHITE_KEY_PLAYING_Z) ?? fit : fit;
}

function withDepthCheck(fit, points) {
  if (!fit) return null;
  const { minShift, maxShift } = depthRange(fit, points);
  return { ...fit, depthUncertain: maxShift >= minShift &&
    Math.max(Math.abs(minShift), Math.abs(maxShift)) > MAX_UNCHECKED_DEPTH_METERS };
}

function seedPoints(points) {
  if (points.length <= MAX_SEED_POINTS) return points;
  const ordered = [...points].sort((a, b) => a.x - b.x);
  return Array.from({ length: MAX_SEED_POINTS }, (_, i) =>
    ordered[Math.round(i * (ordered.length - 1) / (MAX_SEED_POINTS - 1))]);
}

function heightsSeparateConsensus(points, inliers) {
  if (!inliers.length) return false;
  let min = Infinity, max = -Infinity;
  for (const point of inliers) {
    const height = point.position.y - point.y;
    min = Math.min(min, height);
    max = Math.max(max, height);
  }
  const accepted = new Set(inliers);
  return points.every((point) => {
    const height = point.position.y - point.y;
    return accepted.has(point) || height < min - 2 * OUTLIER_DISTANCE_METERS ||
      height > max + 2 * OUTLIER_DISTANCE_METERS;
  });
}

export function fitKeyboardPose(samples) {
  if (samples.length < 2) return null;
  const points = [];
  for (const { midi, position } of samples) {
    const key = pianoKey(midi);
    if (!key || !validPosition(position)) return null;
    points.push({ ...keyPosition(key), position });
  }
  const fit = fitPlayPoints(points);
  if (points.length < 4 || (fit && points.every(makeInlierTest(fit)))) return withDepthCheck(fit, points);

  const minInliers = Math.max(3, Math.floor(points.length / 2) + 1);
  let best = null;
  let bestInliers = [];
  const searched = new Set();
  const seeds = seedPoints(points);
  const consider = (seed) => {
    if (!seed) return;
    const test = makeInlierTest(seed);
    let inliers = [];
    const ids = [];
    for (let i = 0; i < points.length; i++) {
      if (test(points[i])) {
        inliers.push(points[i]);
        ids.push(i);
      }
    }
    const matchesBest = () => inliers.length === bestInliers.length && inliers.every((point, i) => point === bestInliers[i]);
    if (inliers.length < Math.max(minInliers, bestInliers.length) || matchesBest()) return;
    const signature = ids.join(',');
    if (searched.has(signature)) return;
    searched.add(signature);
    while (inliers.length >= Math.max(minInliers, bestInliers.length) && !matchesBest()) {
      const candidate = fitPlayPoints(inliers);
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
  };
  consider(fit);
  // No valid consensus can mix strikes whose adjusted heights differ by more than twice the tolerance.
  if (heightsSeparateConsensus(points, bestInliers)) return withDepthCheck(best, bestInliers);
  for (let i = 0; i < seeds.length; i++) {
    for (let j = i + 1; j < seeds.length; j++) {
      consider(leastSquaresFit([seeds[i], seeds[j]], false));
    }
  }
  return best ? withDepthCheck(best, bestInliers) : withDepthCheck(fit, points);
}

function traceYaw(points, initialYaw) {
  // A narrow strip follows the long edges without weighting densely sampled ends.
  const trim = Math.floor(points.length * 0.05);
  const depths = new Array(points.length);
  const widthAcross = (yaw) => {
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    for (let i = 0; i < points.length; i++) depths[i] = points[i].x * sin + points[i].z * cos;
    depths.sort((a, b) => a - b);
    return depths[depths.length - 1 - trim] - depths[trim];
  };
  let yaw = initialYaw;
  let width = widthAcross(yaw);
  let step = Math.PI / 72;
  for (const radius of [10, 4, 4, 4]) {
    const center = yaw;
    for (let i = -radius; i <= radius; i++) {
      if (!i) continue;
      const candidate = center + i * step;
      const candidateWidth = widthAcross(candidate);
      if (candidateWidth < width) {
        yaw = candidate;
        width = candidateWidth;
      }
    }
    step /= 4;
  }
  return yaw;
}

export function fitKeyboardTrace(points, viewerPosition) {
  if (points.length < 2 || !validPosition(viewerPosition) || !points.every(validPosition)) return null;
  const heights = points.map((point) => point.y).sort((a, b) => a - b);
  const plane = heights[Math.floor((heights.length - 1) / 4)];
  points = points.filter((point) => point.y <= plane + MAX_TRACE_LIFT_METERS);
  if (points.length < 2) return null;
  const mean = points.reduce((sum, point) => ({
    x: sum.x + point.x / points.length, z: sum.z + point.z / points.length,
  }), { x: 0, z: 0 });
  let xx = 0, xz = 0, zz = 0;
  for (const point of points) {
    const dx = point.x - mean.x, dz = point.z - mean.z;
    xx += dx * dx;
    xz += dx * dz;
    zz += dz * dz;
  }
  const pcaYaw = -0.5 * Math.atan2(2 * xz, xx - zz);
  let yaw = traceYaw(points, pcaYaw);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const sorted = (project) => points.map(project).sort((a, b) => a - b);
  const along = sorted((p) => (p.x - mean.x) * cos - (p.z - mean.z) * sin);
  const across = sorted((p) => (p.x - mean.x) * sin + (p.z - mean.z) * cos);
  const retainedHeights = sorted((p) => p.y);
  const trim = Math.floor(points.length * 0.02);
  const last = points.length - 1 - trim;
  const span = along[last] - along[trim];
  if (span < MIN_TRACE_SPAN_METERS) return null;
  const depth = across[last] - across[trim];
  const lx = (along[last] + along[trim]) / 2;
  const lz = (across[last] + across[trim]) / 2;
  const x = mean.x + lx * cos + lz * sin;
  const z = mean.z - lx * sin + lz * cos;
  const y = (retainedHeights[Math.floor((points.length - 1) / 2)] +
    retainedHeights[Math.floor(points.length / 2)]) / 2;
  if ((viewerPosition.x - x) * sin + (viewerPosition.z - z) * cos < 0) yaw += Math.PI;
  return { x, y, z, yaw, span, depth, pointCount: points.length };
}

export class KeyboardTraceCalibration {
  points = [];
  fit = null;

  capture(point, viewerPosition) {
    if (!validPosition(point) || (this.fit && point.y > this.fit.y + MAX_TRACE_LIFT_METERS)) return false;
    const last = this.points.at(-1);
    if (last && distanceSquared(last, point) < MIN_TRACE_STEP_METERS ** 2) return false;
    const { x, y, z } = point;
    this.points.push({ x, y, z });
    this.fit = fitKeyboardTrace(this.points, viewerPosition) ?? this.fit;
    return true;
  }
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
