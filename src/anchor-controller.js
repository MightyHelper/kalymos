const STORAGE_KEY = 'kalymos.keyboard-offset';
const ZERO = { x: 0, y: 0, z: 0, yaw: 0 };

export class AnchorController {
  constructor(storage, makeTransform = (position, orientation) => new XRRigidTransform(position, orientation)) {
    this.storage = storage;
    this.makeTransform = makeTransform;
    this.offset = { ...ZERO };
    try {
      const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
      for (const axis of Object.keys(ZERO)) {
        if (Number.isFinite(saved?.[axis])) this.offset[axis] = saved[axis];
      }
    } catch {
      // Storage may be disabled.
    }
    this.reset();
  }

  reset() {
    this.epoch = (this.epoch ?? 0) + 1;
    this.anchor?.delete();
    this.anchor = null;
    this.base = null;
    this.aligning = false;
    this.pending = false;
    this.status = '';
  }

  nudge(axis, delta) {
    if (!Object.hasOwn(ZERO, axis) || !Number.isFinite(delta)) return;
    this.offset[axis] += delta;
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.offset));
    } catch {
      // The offset still works for this page.
    }
  }

  setAligning(aligning) {
    if (this.pending) return;
    this.aligning = aligning;
  }

  update(frame, space) {
    if (this.anchor && frame.trackedAnchors?.has(this.anchor)) {
      const transform = frame.getPose(this.anchor.anchorSpace, space)?.transform;
      if (transform) {
        const { x, y, z, w } = transform.orientation;
        const yaw = Math.atan2(2 * (w * y + z * x), 1 - 2 * (x * x + y * y));
        const position = transform.position;
        this.base = { x: position.x, y: position.y, z: position.z, yaw };
      }
    }
    return this.placement;
  }

  get placement() {
    if (!this.base) return null;
    const { x, y, z, yaw } = this.base;
    const { x: dx, y: dy, z: dz, yaw: dyaw } = this.offset;
    return {
      x: x + dx * Math.cos(yaw) + dz * Math.sin(yaw),
      y: y + dy,
      z: z - dx * Math.sin(yaw) + dz * Math.cos(yaw),
      yaw: yaw + dyaw,
    };
  }

  async pin(frame, space, base = this.base) {
    if (!this.aligning || this.pending || !base) return;
    const epoch = this.epoch;
    this.aligning = false;
    this.pending = true;
    this.anchor?.delete();
    this.anchor = null;
    this.base = base;
    try {
      if (!frame.createAnchor) throw new Error('Anchors unavailable');
      const { x, y, z, yaw } = base;
      const anchor = await frame.createAnchor(this.makeTransform({ x, y, z }, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }), space);
      if (this.epoch !== epoch) anchor.delete();
      else this.anchor = anchor;
    } catch {
      // Keep the stationary reference-space placement on devices without anchors.
    } finally {
      if (this.epoch === epoch) {
        this.pending = false;
        this.status = this.anchor ? 'Pinned · alignment locked' : 'Position fixed for this session · XR anchors unavailable';
      }
    }
  }
}
