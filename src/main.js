import { AnchorController } from './anchor-controller.js';
import { connectMidi } from './midi-input.js';
import { generateExercise, PIECES } from './music.js';
import { PracticeEngine } from './practice-engine.js';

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
const placementActions = {
  left: ['x', -0.02], right: ['x', 0.02], up: ['y', 0.02], down: ['y', -0.02],
  away: ['z', -0.02], closer: ['z', 0.02], 'turn-left': ['yaw', 0.035], 'turn-right': ['yaw', -0.035],
};
let storage;
try { storage = window.localStorage; } catch { /* Optional on this origin. */ }
const anchor = new AnchorController(storage);
const engine = new PracticeEngine({ piece: PIECES.scale });
const sustainedKeys = new Set();
let pedalDown = false;
let midiStatus = '';
let scene;
let immersive = false;
let alignOnEntry = false;
let supported = false;
let failure = '';
let seed = Date.now() >>> 0;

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
  setText($('offset'), 'Saved offsets (cm): left/right ' + Math.round(x * 100) +
    ', height ' + Math.round(y * 100) + ', depth ' + Math.round(z * 100) +
    ' · rotation ' + Math.round(yaw * 180 / Math.PI) + '°');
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
      'Aim at the keyboard center and pinch, or pin the current position.' :
      anchor.status || 'Select Align / Pin on the panel to place the keyboard.');
  }
}

function changeTempo(value) {
  bpm.value = Math.min(Number(bpm.max), Math.max(Number(bpm.min), value));
  engine.setTempo(Number(bpm.value), performance.now());
  setText($('tempo'), bpm.value + ' BPM');
}

function resetPractice(settings) {
  sustainedKeys.clear();
  engine.reset(settings);
}

function choosePiece() {
  const generated = pieceSelect.value === 'generated';
  $('generator').hidden = !generated;
  const piece = generated ? generateExercise(difficulty.value, seed) : PIECES[pieceSelect.value];
  resetPractice({ piece, mode: mode.value, bpm: piece.bpm });
  changeTempo(piece.bpm);
  renderControls();
}

function syncAlign() {
  align.setAttribute('aria-pressed', String(immersive ? anchor.aligning : alignOnEntry));
  pin.hidden = !immersive;
}

function action(name) {
  if (name === 'play') {
    const now = performance.now();
    if (engine.done) resetPractice();
    if (playing()) engine.pause(now);
    else engine.start(now);
  } else if (name === 'slower' || name === 'faster') {
    changeTempo(engine.bpm + (name === 'slower' ? -5 : 5));
  } else if (name === 'notation') {
    notation.selectedIndex = (notation.selectedIndex + 1) % notation.options.length;
  } else if (name === 'align') {
    if (immersive) anchor.setAligning(!anchor.aligning);
    else alignOnEntry = !alignOnEntry;
    syncAlign();
  } else if (name === 'pin' && immersive) {
    scene.pin();
  } else if (Object.hasOwn(placementActions, name) && anchor.aligning) {
    anchor.nudge(...placementActions[name]);
    syncOffset();
  }
  renderControls();
}

for (const [id, piece] of Object.entries(PIECES)) pieceSelect.add(new Option(piece.title, id));
pieceSelect.add(new Option('Generate a new exercise', 'generated'));
pieceSelect.addEventListener('change', choosePiece);
difficulty.addEventListener('change', choosePiece);
$('generate').addEventListener('click', () => { seed = (seed + 1) >>> 0; choosePiece(); });
mode.addEventListener('change', () => { resetPractice({ mode: mode.value }); renderControls(); });
bpm.addEventListener('input', () => changeTempo(Number(bpm.value)));
$('play').addEventListener('click', () => action('play'));
$('restart').addEventListener('click', () => { resetPractice(); renderControls(); });
align.addEventListener('click', () => action('align'));
pin.addEventListener('click', () => action('pin'));
for (const button of hud.querySelectorAll('[data-axis]')) {
  button.addEventListener('click', () => {
    if (immersive && !anchor.aligning) return;
    anchor.nudge(button.dataset.axis, Number(button.dataset.delta));
    syncOffset();
  });
}

const enableWebMidi = connectMidi({
  noteOn: (note, velocity, now) => {
    sustainedKeys.delete(note);
    engine.noteOn(note, velocity, now);
    renderControls();
  },
  noteOff: (note, { forced = false } = {}) => {
    if (!forced && pedalDown && engine.pressed.has(note)) sustainedKeys.add(note);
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
      tick: () => {
        if (immersive) syncAlign();
        renderControls();
      },
      state: () => ({
        playLabel: playLabel(), bpm: engine.bpm, notation: notation.value,
        aligning: anchor.aligning, immersive, sustainedKeys,
        placementStatus: anchor.pending ? 'PINNING…' : anchor.anchor ? 'PINNED' : anchor.status ? 'SESSION POSITION' : '',
      }),
      onEnd: () => {
        immersive = false;
        engine.pause(performance.now());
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
    await scene.enter(alignOnEntry);
    immersive = true;
    alignOnEntry = false;
    failure = '';
  } catch {
    failure = 'Could not enter AR. Allow immersive access in the browser, then try again.';
  }
  syncXR();
});

choosePiece();
syncOffset();
initialize();
