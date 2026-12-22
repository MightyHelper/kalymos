import assert from 'node:assert/strict';
import test from 'node:test';
import { AnchorController } from '../src/anchor-controller.js';

const base = { x: 1, y: 0.8, z: -1, yaw: 0 };
const transform = (position, orientation) => ({ position, orientation });

test('offsets nudge relative to the piano and persist without a room position', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  const controller = new AnchorController(storage);
  assert.equal(controller.placement, null);
  controller.base = { ...base, yaw: Math.PI / 2 };
  controller.nudge('x', 0.02);
  controller.nudge('y', 0.02);
  controller.nudge('yaw', 0.1);
  controller.nudge('unrecognized', 10);
  assert.deepEqual(controller.placement, { x: 1, y: 0.8200000000000001, z: -1.02, yaw: Math.PI / 2 + 0.1 });
  const reloaded = new AnchorController(storage);
  assert.deepEqual(reloaded.offset, controller.offset);
  assert.equal(reloaded.placement, null);
});

test('pinning requires explicit alignment, locks, and uses tracked anchor poses', async () => {
  const controller = new AnchorController(undefined, transform);
  const space = {};
  let pins = 0;
  let deletes = 0;
  const anchor = { anchorSpace: {}, delete: () => { deletes++; } };
  const frame = {
    createAnchor: async (pose, refSpace) => {
      assert.equal(refSpace, space);
      assert.deepEqual(pose, transform({ x: 1, y: 0.8, z: -1 }, { x: 0, y: 0, z: 0, w: 1 }));
      pins++;
      return anchor;
    },
    trackedAnchors: new Set(),
    getPose: (anchorSpace, refSpace) => {
      assert.equal(anchorSpace, anchor.anchorSpace);
      assert.equal(refSpace, space);
      return { transform: transform({ x: 2, y: 1, z: -2 }, { x: 0, y: 0, z: 0, w: 1 }) };
    },
  };
  await controller.pin(frame, space, base);
  assert.equal(pins, 0);
  controller.setAligning(true);
  await controller.pin(frame, space, base);
  await controller.pin(frame, space, base);
  assert.equal(pins, 1);
  assert.equal(controller.aligning, false);
  assert.deepEqual(controller.update(frame, space), base);
  frame.trackedAnchors.add(anchor);
  assert.deepEqual(controller.update(frame, space), { x: 2, y: 1, z: -2, yaw: 0 });
  controller.reset();
  assert.equal(deletes, 1);
  assert.equal(controller.placement, null);
});

test('anchor failures keep session placement and stale async results are deleted', async () => {
  const storage = { getItem: () => '{', setItem: () => { throw new Error('Blocked'); } };
  const controller = new AnchorController(storage, transform);
  controller.nudge('x', 0.02);
  assert.equal(controller.offset.x, 0.02);
  controller.setAligning(true);
  await controller.pin({}, {}, base);
  assert.match(controller.status, /XR anchors unavailable/);
  assert.equal(controller.placement.x, 1.02);
  let finish;
  let deleted = false;
  controller.setAligning(true);
  const pending = controller.pin({ createAnchor: () => new Promise((resolve) => { finish = resolve; }) }, {}, base);
  controller.reset();
  finish({ delete: () => { deleted = true; } });
  await pending;
  assert.equal(deleted, true);
  assert.equal(controller.anchor, null);
});
