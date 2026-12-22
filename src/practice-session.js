import { generateExercise, PIECES } from './music.js';
import { PracticeEngine } from './practice-engine.js';

const KEY = 'kalymos.practice.v1';
const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'];
const NOTATIONS = ['Standard', 'Synthesia', 'Both'];
const MODES = ['wait', 'flow'];
const validBpm = (value) => Number.isFinite(value) && value >= 40 && value <= 180;
const validSeed = (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
const validPiece = (value) => typeof value === 'string' && (value === 'generated' || Object.hasOwn(PIECES, value));

export class PracticeSession {
  constructor(storage, seed = Date.now() >>> 0) {
    this.storage = storage;
    let saved;
    try { saved = JSON.parse(storage?.getItem(KEY)); } catch { /* Optional storage. */ }
    const settings = saved?.settings;
    this.settings = {
      piece: validPiece(settings?.piece) ? settings.piece : 'scale',
      difficulty: DIFFICULTIES.includes(settings?.difficulty) ? settings.difficulty : 'beginner',
      notation: NOTATIONS.includes(settings?.notation) ? settings.notation : 'Standard',
      mode: MODES.includes(settings?.mode) ? settings.mode : 'wait',
      seed: validSeed(settings?.seed) ? settings.seed : seed,
    };
    this.tempos = Object.create(null);
    this.attempts = Object.create(null);
    for (const key of [...Object.keys(PIECES), ...DIFFICULTIES.map((level) => 'generated:' + level)]) {
      if (validBpm(saved?.tempos?.[key])) this.tempos[key] = saved.tempos[key];
      for (const mode of MODES) {
        if (saved?.attempts?.[key + ':' + mode]) this.attempts[key + ':' + mode] = saved.attempts[key + ':' + mode];
      }
    }
    this.loadAttempt();
    this.checkpoint();
    this.lastSaved = this.serialize();
  }

  get pieceKey() {
    const { piece, difficulty } = this.settings;
    return piece === 'generated' ? 'generated:' + difficulty : piece;
  }

  get attemptKey() { return this.pieceKey + ':' + this.settings.mode; }

  loadAttempt() {
    const { piece: id, difficulty, seed, mode } = this.settings;
    const piece = id === 'generated' ? generateExercise(difficulty, seed) : PIECES[id];
    const options = { piece, mode, bpm: this.tempos[this.pieceKey] ?? piece.bpm };
    if (this.engine) this.engine.reset(options);
    else this.engine = new PracticeEngine(options);
    this.engine.restore(this.attempts[this.attemptKey]);
  }

  select({ piece = this.settings.piece, difficulty = this.settings.difficulty, mode = this.settings.mode }, now) {
    if (!validPiece(piece) || !DIFFICULTIES.includes(difficulty) || !MODES.includes(mode)) return;
    if (piece !== this.settings.piece || (piece === 'generated' && difficulty !== this.settings.difficulty) ||
        mode !== this.settings.mode) {
      this.engine.pause(now);
      this.checkpoint();
      Object.assign(this.settings, { piece, difficulty, mode });
      this.loadAttempt();
    } else {
      this.settings.difficulty = difficulty;
    }
    this.save();
  }

  setNotation(notation) {
    if (!NOTATIONS.includes(notation)) return;
    this.settings.notation = notation;
    this.save();
  }

  setTempo(bpm, now) {
    if (!validBpm(bpm)) return;
    this.engine.setTempo(bpm, now);
    this.tempos[this.pieceKey] = bpm;
    this.save();
  }

  newExercise() {
    if (this.settings.piece !== 'generated') return;
    this.settings.seed = (this.settings.seed + 1) >>> 0;
    for (const key of Object.keys(this.attempts)) {
      if (key.startsWith('generated:')) delete this.attempts[key];
    }
    this.loadAttempt();
    this.save();
  }

  restart() {
    this.engine.reset();
    this.save();
  }

  checkpoint() {
    this.attempts[this.attemptKey] = this.engine.snapshot();
  }

  serialize() {
    return JSON.stringify({ settings: this.settings, tempos: this.tempos, attempts: this.attempts });
  }

  save() {
    this.checkpoint();
    try {
      const next = this.serialize();
      if (next === this.lastSaved) return;
      this.storage?.setItem(KEY, next);
      this.lastSaved = next;
    } catch { /* Keep this page's progress in memory. */ }
  }
}
