export const PANEL_POSITION = { x: 0.19, y: 1.02, z: -0.28 };

const DESKTOP_ROWS = [['play'], ['slower', 'faster'], ['notation'], ['align']];
const PRACTICE_ROWS = [
  ['play', 'restart'], ['slower', 'faster'], ['notation', 'mode'], ['piece'], ['align', 'exit'],
];
const ALIGN_ROWS = [
  ['left', 'right'], ['up', 'down'], ['away', 'closer'], ['turn-left', 'turn-right'], ['lock', 'exit'],
];

export function panelRows(immersive, aligning) {
  return immersive ? (aligning ? ALIGN_ROWS : PRACTICE_ROWS) : DESKTOP_ROWS;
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

export function pauseObscuredFlow(visibility, engine, now) {
  if (visibility !== 'visible' && engine.mode === 'flow') engine.pause(now, { advance: false });
}

export function xrSessionOptions(hud) {
  return {
    optionalFeatures: ['anchors', 'local-floor', 'hand-tracking', 'dom-overlay', 'depth-sensing'],
    domOverlay: { root: hud },
    depthSensing: {
      usagePreference: ['cpu-optimized', 'gpu-optimized'],
      dataFormatPreference: ['luminance-alpha', 'float32'],
    },
  };
}
