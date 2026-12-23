import { AnchorController } from './anchor-controller.js';
import { KeyboardCalibration, KeyboardTraceCalibration } from './keyboard-calibration.js';
import { connectMidi } from './midi-input.js';
import { PIECES } from './music.js';
import { pianoKey } from './piano-layout.js';
import { PracticeSession } from './practice-session.js';

const $ = (id) => document.getElementById(id);
const hud = $('hud');
const pieceSelect = $('piece');
const notation = $('notation');
const mode = $('mode');
const bpm = $('bpm');
const difficulty = $('difficulty');
const enter = $('enter');
const align = $('align');
const pin = $('pin');
const step = $('alignment-step');
const placementActions = {
  left: ['x', -1], right: ['x', 1], up: ['y', 1], down: ['y', -1],
  away: ['z', -1], closer: ['z', 1], 'turn-left': ['yaw', 1], 'turn-right': ['yaw', -1],
};
let storage;
try { storage = window.localStorage; } catch { /* Optional on this origin. */ }
const anchor = new AnchorController(storage);
const practice = new PracticeSession(storage);
const { engine } = practice;
const sustainedKeys = new Set();
const calibrationKeys = new Set();
let pedalDown = false;
let midiStatus = '';
let scene;
let immersive = false;
let calibration;
let calibrationMode;
let calibrationHint = '';
let calibrationResult = '';
let alignOnEntry = false;
let supported = false;
let failure = '';
let lastCheckpoint = 0;
let wasPlaying = false;

function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function playing() {
  return engine.started !== null && engine.paused === null && !engine.done;
}

function renderMidiStatus() {
  setText($('midi-status'), midiStatus + (pedalDown ? ' · Sustain' : ''));
}

function playLabel() {
  if (engine.done) return 'Play again';
  if (engine.paused !== null) return 'Resume';
  return playing() ? 'Pause' : 'Start practice';
}

function syncOffset() {
  const { x, y, z, yaw } = anchor.offset;
  setText($('offset'), 'Saved offsets (mm): left/right ' + Math.round(x * 1000) +
    ', height ' + Math.round(y * 1000) + ', depth ' + Math.round(z * 1000) +
    ' · rotation ' + (yaw * 180 / Math.PI).toFixed(1) + '°');
}

function stepLabel() {
  return anchor.step === 'fine' ? 'Step: Fine' : 'Step: Coarse';
}

function fitLabel(fit) {
  return 'FIT ±' + Math.round(fit.rmsError * 1000) + ' mm' + (fit.depthUncertain ? ' · CHECK DEPTH' : '');
}

function calibrationPrompt() {
  if (!calibration) return '';
  if (calibrationMode === 'trace') {
    return calibration.fit ? calibration.fit.span.toFixed(2) + ' m TRACED · LOCK & PIN' : 'TRACE THE OUTLINE TO BEGIN';
  }
  const count = calibration.sampleCount;
  const notes = count + (count === 1 ? ' NOTE · ' : ' NOTES · ');
  const fit = calibration.fit;
  if (!fit) return notes + (calibrationHint || (count ? 'PLAY WIDELY SPACED KEYS' : 'PLAY ANY KEYS'));
  const hint = calibrationHint || (fit.rmsError > 0.015 ? 'PLAY MORE' : fit.depthUncertain ? '' : 'LOCK & PIN');
  return notes + fitLabel(fit) + (hint ? ' · ' + hint : '');
}

function stopCalibration() {
  calibration = undefined;
  calibrationMode = undefined;
  calibrationHint = '';
  calibrationKeys.clear();
}

function lockPlacement() {
  if (calibration) {
    if (!calibration.fit) {
      calibrationHint = 'PLAY WIDELY SPACED KEYS';
      return;
    }
    calibrationResult = calibrationMode === 'trace' ? 'TRACE ALIGNED' : fitLabel(calibration.fit);
  }
  scene.pin();
}

function renderControls() {
  const { hits, misses, streak, accuracy, notesPerMinute } = engine.stats();
  setText($('stats'), hits + ' hits · ' + misses + ' misses · ' + streak + ' streak · ' +
    (accuracy === null ? '–' : accuracy + '%') + ' accuracy · ' + notesPerMinute +
    ' notes/min' + (engine.done ? ' · Complete' : ''));
  const waiting = engine.mode === 'wait';
  let practiceStatus = waiting ? 'Ready · Play the first note to start.' :
    'Ready · Select Start practice for a two-beat count-in.';
  if (engine.done) {
    practiceStatus = 'Complete · Select Play again for another try.';
  } else if (engine.paused !== null) {
    practiceStatus = 'Paused · Select Resume to continue.';
  } else if (playing()) {
    practiceStatus = waiting ? 'Practicing · Play the highlighted notes at your own pace.' :
      engine.beat < 0 ? 'Count-in · Get ready for the first note.' : 'Practicing · Follow the beat.';
  }
  setText($('play'), playLabel());
  setText($('practice-status'), practiceStatus);
  if (immersive) {
    pin.disabled = !anchor.aligning || !anchor.base;
    setText($('xr-status'), anchor.pending ? 'Pinning…' : anchor.aligning ?
      (calibration ? (calibrationMode === 'trace' ? 'Trace the edges of the keys with one fingertip. ' :
        'Play any keys with any fingertip. ') + calibrationPrompt() :
        'Select Calibrate (Play) or Calibrate (Trace), or aim at the center of the keys and pinch to place manually.') :
      anchor.status || 'Select Align / Pin on the panel to place the keyboard.');
  }
}

function changeTempo(value) {
  practice.setTempo(Math.min(Number(bpm.max), Math.max(Number(bpm.min), value)), performance.now());
  syncTempo();
}

function syncTempo() {
  bpm.value = engine.bpm;
  setText($('tempo'), bpm.value + ' BPM');
}

function syncPractice() {
  $('generator').hidden = practice.settings.piece !== 'generated';
  syncTempo();
  renderControls();
}

function changeAttempt(change) {
  const events = engine.events;
  change();
  if (events !== engine.events) sustainedKeys.clear();
}

function restartPractice() {
  changeAttempt(() => practice.restart());
}

function choosePiece() {
  changeAttempt(() => practice.select({
    piece: pieceSelect.value, difficulty: difficulty.value, mode: mode.value,
  }, performance.now()));
  syncPractice();
}

function syncAlign() {
  align.setAttribute('aria-pressed', String(immersive ? anchor.aligning : alignOnEntry));
  pin.hidden = !immersive;
  setText(step, stepLabel());
}

function action(name) {
  if (name === 'play') {
    const now = performance.now();
    if (engine.done) restartPractice();
    if (playing()) engine.pause(now);
    else engine.start(now);
    practice.save();
  } else if (name === 'restart') {
    restartPractice();
  } else if (name === 'piece') {
    pieceSelect.selectedIndex = (pieceSelect.selectedIndex + 1) % pieceSelect.options.length;
    choosePiece();
  } else if (name === 'mode') {
    mode.value = mode.value === 'wait' ? 'flow' : 'wait';
    choosePiece();
  } else if (name === 'exit') {
    scene.exit();
  } else if (name === 'slower' || name === 'faster') {
    changeTempo(engine.bpm + (name === 'slower' ? -5 : 5));
  } else if (name === 'notation') {
    notation.selectedIndex = (notation.selectedIndex + 1) % notation.options.length;
    practice.setNotation(notation.value);
  } else if (name === 'align') {
    if (immersive && anchor.aligning) lockPlacement();
    else if (immersive) {
      calibrationResult = '';
      anchor.setAligning(true);
    } else alignOnEntry = !alignOnEntry;
    syncAlign();
  } else if (name === 'lock' && immersive) {
    lockPlacement();
  } else if ((name === 'calibrate' || name === 'trace-calibration') && immersive && anchor.aligning) {
    const next = name === 'calibrate' ? 'play' : 'trace';
    if (calibrationMode === next) stopCalibration();
    else {
      engine.pause(performance.now());
      practice.save();
      stopCalibration();
      calibrationResult = '';
      calibrationMode = next;
      calibration = next === 'play' ? new KeyboardCalibration() : new KeyboardTraceCalibration();
    }
  } else if (name === 'reset-calibration' && calibrationMode === 'play') {
    calibrationHint = '';
    calibration = new KeyboardCalibration();
  } else if (name === 'reset-trace' && calibrationMode === 'trace') {
    calibration = new KeyboardTraceCalibration();
  } else if (name === 'step' && (!immersive || anchor.aligning)) {
    anchor.toggleStep();
    syncAlign();
  } else if (Object.hasOwn(placementActions, name) && (!immersive || anchor.aligning)) {
    anchor.nudgeStep(...placementActions[name]);
    syncOffset();
  }
  renderControls();
}

for (const [id, piece] of Object.entries(PIECES)) pieceSelect.add(new Option(piece.title, id));
pieceSelect.add(new Option('Generate a new exercise', 'generated'));
pieceSelect.value = practice.settings.piece;
notation.value = practice.settings.notation;
mode.value = practice.settings.mode;
difficulty.value = practice.settings.difficulty;
pieceSelect.addEventListener('change', choosePiece);
difficulty.addEventListener('change', choosePiece);
$('generate').addEventListener('click', () => { changeAttempt(() => practice.newExercise()); syncPractice(); });
mode.addEventListener('change', choosePiece);
notation.addEventListener('change', () => practice.setNotation(notation.value));
bpm.addEventListener('input', () => changeTempo(Number(bpm.value)));
$('play').addEventListener('click', () => action('play'));
$('restart').addEventListener('click', () => action('restart'));
window.addEventListener('pagehide', () => practice.save());
align.addEventListener('click', () => action('align'));
pin.addEventListener('click', () => action('lock'));
step.addEventListener('click', () => action('step'));
for (const button of hud.querySelectorAll('[data-placement]')) {
  button.addEventListener('click', () => action(button.dataset.placement));
}

const enableWebMidi = connectMidi({
  noteOn: (note, velocity, now, isMidi) => {
    if (calibration) {
      if (!isMidi || !pianoKey(note)) return;
      calibrationKeys.add(note);
      if (calibrationMode !== 'play') return;
      const result = calibration.capture(note, scene.calibrationFingertips(now));
      calibrationHint = result === 'no-fingertip' ? 'LIFT FINGER AND TRY AGAIN' : '';
      if (result === 'accepted' && calibration.fit) anchor.previewPlacement(calibration.fit);
      renderControls();
      return;
    }
    sustainedKeys.delete(note);
    engine.noteOn(note, velocity, now);
    if (engine.started !== null) practice.save();
    renderControls();
  },
  noteOff: (note, { forced = false } = {}) => {
    if (calibrationKeys.delete(note) || !engine.pressed.has(note)) return;
    if (!forced && pedalDown) sustainedKeys.add(note);
    engine.noteOff(note);
  },
  status: (text) => {
    midiStatus = text;
    renderMidiStatus();
  },
  pedal: (down) => {
    pedalDown = down;
    if (!down) sustainedKeys.clear();
    renderMidiStatus();
  },
  relayChange: (state, previous) => {
    if (previous === 'streaming' && state !== 'streaming' && engine.mode === 'flow' && playing()) {
      engine.pause(performance.now());
      practice.save();
      renderControls();
    }
  },
});
const webMidi = $('web-midi');
webMidi.hidden = !navigator.requestMIDIAccess;
webMidi.addEventListener('click', async () => {
  webMidi.disabled = true;
  if (await enableWebMidi()) setText(webMidi, 'Web MIDI enabled');
  else webMidi.disabled = false;
});

async function initialize() {
  try {
    const { createScene } = await import('./xr-scene.js');
    scene = createScene($('scene'), hud, anchor, {
      engine: () => engine,
      action: (name) => { if (name !== 'align' || immersive) action(name); },
      calibrationMode: () => calibrationMode,
      tracePoint: (point, viewer) => {
        if (calibrationMode === 'trace' && calibration.capture(point, viewer) && calibration.fit) {
          anchor.previewPlacement(calibration.fit);
        }
      },
      tick: () => {
        if (calibration && !anchor.aligning) stopCalibration();
        const now = performance.now();
        const active = playing();
        if ((active && now - lastCheckpoint >= 1000) || (!active && wasPlaying)) {
          practice.save();
          lastCheckpoint = now;
        }
        wasPlaying = active;
        if (immersive) syncAlign();
        renderControls();
      },
      state: () => ({
        playLabel: playLabel(), bpm: engine.bpm, notation: notation.value,
        mode: engine.mode, title: engine.piece.title,
        aligning: anchor.aligning, immersive, sustainedKeys, calibrationKeys,
        calibrationMode, tracePoints: calibrationMode === 'trace' ? calibration.points : null,
        calibrationPrompt: calibrationPrompt(), stepLabel: stepLabel(),
        placementStatus: anchor.pending ? 'PINNING…' :
          calibrationResult || (anchor.anchor ? 'PINNED' : anchor.status ? 'SESSION POSITION' : ''),
      }),
      onEnd: () => {
        stopCalibration();
        calibrationResult = '';
        immersive = false;
        engine.pause(performance.now());
        practice.save();
        syncXR();
      },
    });
  } catch {
    failure = '3D preview unavailable. Try reloading with WebGL and a network connection.';
  }
  try { supported = Boolean(scene && await navigator.xr?.isSessionSupported('immersive-ar')); } catch { supported = false; }
  syncXR();
}

function syncXR() {
  enter.disabled = !supported;
  setText(enter, immersive ? 'Exit AR' : 'Enter AR');
  setText(align, immersive ? 'Align / Lock' : 'Align on entry');
  if (!immersive) {
    setText($('xr-status'), failure || (supported ?
      'Set up here, then Enter AR. In Quest, use the 3D panel with your hand ray and pinch.' :
      'Immersive AR is unavailable in this browser. Use the desktop preview or open this page in Quest Browser.'));
  }
  syncAlign();
  renderControls();
}

enter.addEventListener('click', async () => {
  enter.disabled = true;
  if (immersive) {
    await scene.exit();
    return;
  }
  try {
    engine.pause(performance.now());
    practice.save();
    await scene.enter(alignOnEntry);
    immersive = true;
    alignOnEntry = false;
    failure = '';
  } catch {
    failure = 'Could not enter AR. Allow immersive access in the browser, then try again.';
  }
  syncXR();
});

syncPractice();
syncOffset();
initialize();
