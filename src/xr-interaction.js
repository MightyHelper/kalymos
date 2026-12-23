export const PANEL_POSITION = { x: 0.19, y: 1.02, z: -0.28 };

const DESKTOP_ROWS = [['play'], ['slower', 'faster'], ['notation'], ['align']];
const PRACTICE_ROWS = [
  ['play', 'restart'], ['slower', 'faster'], ['notation', 'mode'], ['piece'], ['align', 'exit'],
];
const ALIGN_ROWS = [
  ['calibrate', 'trace-calibration'], ['step'], ['left', 'right'], ['up', 'down'], ['away', 'closer'], ['turn-left', 'turn-right'], ['lock', 'exit'],
];

export function panelRows(immersive, aligning, calibrationMode) {
  if (!immersive) return DESKTOP_ROWS;
  if (!aligning) return PRACTICE_ROWS;
  if (calibrationMode === 'play') return [['calibrate', 'reset-calibration'], ...ALIGN_ROWS.slice(1)];
  if (calibrationMode === 'trace') return [['trace-calibration', 'reset-trace'], ...ALIGN_ROWS.slice(1)];
  return ALIGN_ROWS;
}

export function fingertipStrike(history) {
  const latest = history.at(-1);
  if (!latest) return null;
  let high = -Infinity;
  let earlier = 0;
  let contact = latest;
  let dy = 0;
  for (const point of history) {
    while (earlier < history.length && point.at - history[earlier].at >= 24) {
      high = Math.max(high, history[earlier++].y);
    }
    if (point.y - high <= dy) {
      dy = point.y - high;
      contact = point;
    }
  }
  return { ...contact, dy };
}

export function movingFingertip(tips) {
  let best;
  for (const tip of tips) {
    if (tip.motion < 0.004) continue;
    if (!best || (tip.index === best.index ? tip.motion > best.motion : tip.index)) best = tip;
  }
  return best;
}
export function isHandInPlayZone(point) {
  return Boolean(point && Math.abs(point.x) <= 0.90 && point.y >= -0.25 && point.y <= 0.32 &&
    point.z >= -0.18 && point.z <= 0.48);
}

export function selectIntent({ blocked, panel, target }) {
  if (blocked) return null;
  if (panel) return panel.action ? { action: panel.action } : null;
  return target ? { target } : null;
}

export function alignmentTarget(origin, direction, height, viewer) {
  if (direction.y > -0.08) return null;
  const distance = (height - origin.y) / direction.y;
  if (!Number.isFinite(distance) || distance < 0.1 || distance > 3) return null;
  const x = origin.x + direction.x * distance;
  const z = origin.z + direction.z * distance;
  return { x, y: height, z, yaw: Math.atan2(viewer.x - x, viewer.z - z) };
}

export function xrSessionOptions(hud) {
  return {
    optionalFeatures: ['anchors', 'local-floor', 'hand-tracking', 'dom-overlay'],
    domOverlay: { root: hud },
  };
}
