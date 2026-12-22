import { pianoKey } from './piano-layout.js';

const MAX_XR_FRAME_GAP_MS = 500;
const HIT_WINDOW_EPSILON_MS = 1e-6;

export class PracticeEngine {
  pressed = new Set();
  xrActive = false;
  xrInterrupted = false;

  constructor({ piece, mode = 'wait', bpm = piece.bpm, hitWindowMs = 160 }) {
    this.hitWindowMs = hitWindowMs;
    this.reset({ piece, mode, bpm });
  }

  reset({ piece = this.piece, mode = this.mode, bpm = this.bpm } = {}) {
    if (!['wait', 'flow'].includes(mode) || !Number.isFinite(bpm) || bpm <= 0) throw new RangeError('Invalid practice settings');
    this.piece = piece;
    this.mode = mode;
    this.bpm = bpm;
    this.events = piece.events.map((event) => ({ ...event, hit: new Set(), expired: false }));
    this.pressed.clear();
    this.index = 0;
    this.beat = mode === 'flow' ? -2 : 0;
    this.started = null;
    this.ended = null;
    this.paused = null;
    this.elapsedMs = 0;
    this.lastUpdate = null;
    this.feedback = null;
    this.hits = 0;
    this.misses = 0;
    this.streak = 0;
  }

  get target() { return this.events[this.index]; }
  get done() { return this.index >= this.events.length; }
  get msPerBeat() { return 60000 / this.bpm; }
  get flowHitWindowBeats() { return (this.hitWindowMs + HIT_WINDOW_EPSILON_MS) / this.msPerBeat; }
  get acceptingFlowInput() {
    return this.started !== null && this.paused === null && this.beat >= -this.flowHitWindowBeats;
  }

  flowHitEvents() {
    if (!this.acceptingFlowInput) return [];
    const window = this.flowHitWindowBeats;
    return this.events.slice(this.index)
      .filter((event) => Math.abs(event.beat - this.beat) <= window)
      .sort((a, b) => Math.abs(a.beat - this.beat) - Math.abs(b.beat - this.beat));
  }

  snapshot() {
    return {
      started: this.started !== null, index: this.index, beat: this.beat, elapsedMs: this.elapsedMs,
      hits: this.hits, misses: this.misses, streak: this.streak,
      events: this.events.map(({ hit, expired }) => ({ hit: [...hit], expired })),
    };
  }

  restore(saved) {
    const count = (value) => Number.isSafeInteger(value) && value >= 0;
    if (typeof saved?.started !== 'boolean' || !count(saved.index) || saved.index > this.events.length ||
        !Number.isFinite(saved.beat) || saved.beat < (this.mode === 'flow' ? -2 : 0) ||
        !Number.isFinite(saved.elapsedMs) || saved.elapsedMs < 0 ||
        !count(saved.hits) || !count(saved.misses) || !count(saved.streak) || saved.streak > saved.hits ||
        !Array.isArray(saved.events) || saved.events.length !== this.events.length) return false;
    const hits = saved.events.map((event, i) => {
      if (!Array.isArray(event?.hit) || typeof event.expired !== 'boolean' ||
          !event.hit.every((midi) => this.events[i].notes.some((note) => note.midi === midi))) return null;
      return new Set(event.hit);
    });
    if (hits.includes(null) || hits.reduce((n, hit) => n + hit.size, 0) !== saved.hits) return false;
    this.events = this.events.map((event, i) => ({ ...event, hit: hits[i], expired: saved.events[i].expired }));
    for (const field of ['index', 'beat', 'elapsedMs', 'hits', 'misses', 'streak']) this[field] = saved[field];
    this.started = saved.started ? 0 : null;
    this.paused = saved.started && !this.done ? 0 : null;
    this.ended = this.done && saved.started ? 0 : null;
    this.lastUpdate = this.feedback = null;
    this.pressed.clear();
    return true;
  }

  setXRState(active, interrupted = false, nowMs = 0) {
    this.xrActive = active;
    this.xrInterrupted = active && interrupted;
    if (this.xrInterrupted && this.started !== null && this.paused === null && !this.done) this.paused = nowMs;
  }

  start(nowMs) {
    if (this.xrInterrupted || this.done || (this.started !== null && this.paused === null)) return;
    if (this.started === null) this.started = nowMs;
    this.paused = null;
    this.lastUpdate = nowMs;
  }

  pause(nowMs) {
    if (this.started === null || this.paused !== null || this.done) return;
    if (!this.xrActive) this.update(nowMs);
    if (!this.done) this.paused = nowMs;
  }

  setTempo(bpm, nowMs) {
    if (!Number.isFinite(bpm) || bpm <= 0) throw new RangeError('Invalid tempo');
    if (!this.xrActive) this.update(nowMs);
    this.bpm = bpm;
  }

  update(nowMs) {
    if (this.started === null || this.paused !== null || this.done) return;
    if (this.xrActive && this.#pauseOnXRFrameGap(nowMs)) return;
    const delta = Math.max(0, nowMs - this.lastUpdate);
    this.lastUpdate = Math.max(nowMs, this.lastUpdate);
    if (this.mode === 'wait') {
      this.elapsedMs += delta;
      return;
    }
    this.elapsedMs += Math.max(0, delta + Math.min(0, this.beat) * this.msPerBeat);
    this.beat += delta / this.msPerBeat;
    while (this.target && this.beat - this.target.beat > this.flowHitWindowBeats) {
      const target = this.target;
      if (target.hit.size < target.notes.length) {
        this.miss(target.notes.length - target.hit.size, nowMs, target);
        target.expired = true;
      }
      this.advance(nowMs);
    }
  }

  #pauseOnXRFrameGap(nowMs) {
    if (this.started === null || this.paused !== null || this.done ||
        nowMs - this.lastUpdate <= MAX_XR_FRAME_GAP_MS) return false;
    this.paused = nowMs;
    return true;
  }

  noteOn(midi, velocity, nowMs) {
    if (!pianoKey(midi)) return;
    if (velocity <= 0) return this.noteOff(midi);
    if (this.xrInterrupted) return;
    if (this.pressed.has(midi)) return;
    this.pressed.add(midi);
    if (this.mode === 'wait' && this.started === null) this.start(nowMs);
    if (this.xrActive) this.#pauseOnXRFrameGap(nowMs);
    else this.update(nowMs);
    if (this.started === null || this.paused !== null || this.done) return;
    if (this.mode === 'flow' && !this.acceptingFlowInput) return;
    const target = this.mode === 'wait' ? this.target : this.flowHitEvents().find(
      (event) => !event.hit.has(midi) && event.notes.some((note) => note.midi === midi),
    );
    if (!target || !target.notes.some((note) => note.midi === midi)) {
      this.miss(1, nowMs, this.target, midi);
      return;
    }
    if (target.hit.has(midi)) return;
    target.hit.add(midi);
    this.hits++;
    this.streak++;
    this.feedback = { type: 'hit', event: target, midi, at: nowMs };
    while (this.target && this.target.hit.size === this.target.notes.length) this.advance(nowMs);
  }

  noteOff(midi) {
    this.pressed.delete(midi);
  }

  miss(count, nowMs, event, midi) {
    this.misses += count;
    this.streak = 0;
    this.feedback = { type: 'miss', event, at: nowMs, count, midi };
  }

  advance(nowMs) {
    this.index++;
    if (this.done) this.ended = nowMs;
    if (this.mode === 'wait' && !this.done) this.beat = this.target.beat;
  }

  stats() {
    const attempts = this.hits + this.misses;
    const seconds = this.elapsedMs / 1000;
    return {
      hits: this.hits,
      misses: this.misses,
      streak: this.streak,
      accuracy: attempts ? Math.round(100 * this.hits / attempts) : null,
      notesPerMinute: seconds >= 1 ? Math.round(60 * this.hits / seconds) : 0,
    };
  }
}
