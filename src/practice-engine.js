import { pianoKey } from './piano-layout.js';

const HIT_WINDOW_EPSILON_MS = 1e-6;

export class PracticeEngine {
  pressed = new Set();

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

  start(nowMs) {
    if (this.done || (this.started !== null && this.paused === null)) return;
    if (this.started === null) this.started = nowMs;
    this.paused = null;
    this.lastUpdate = nowMs;
  }

  pause(nowMs) {
    if (this.started === null || this.paused !== null || this.done) return;
    this.update(nowMs);
    if (!this.done) this.paused = nowMs;
  }

  setTempo(bpm, nowMs) {
    if (!Number.isFinite(bpm) || bpm <= 0) throw new RangeError('Invalid tempo');
    this.update(nowMs);
    this.bpm = bpm;
  }

  update(nowMs) {
    if (this.started === null || this.paused !== null || this.done) return;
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

  noteOn(midi, velocity, nowMs) {
    if (!pianoKey(midi)) return;
    if (velocity <= 0) return this.noteOff(midi);
    if (this.pressed.has(midi)) return;
    this.pressed.add(midi);
    if (this.mode === 'wait' && this.started === null) this.start(nowMs);
    this.update(nowMs);
    if (this.started === null || this.paused !== null || this.done) return;
    if (this.mode === 'flow' && !this.acceptingFlowInput) return;
    const target = this.mode === 'wait' ? this.target : this.flowHitEvents().find(
      (event) => !event.hit.has(midi) && event.notes.some((note) => note.midi === midi),
    );
    if (!target || !target.notes.some((note) => note.midi === midi)) {
      this.miss(1, nowMs, this.target);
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

  miss(count, nowMs, event) {
    this.misses += count;
    this.streak = 0;
    this.feedback = { type: 'miss', event, at: nowMs };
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
