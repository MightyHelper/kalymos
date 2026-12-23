import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { pianoKey } from '../src/piano-layout.js';

class Control {
  options = [];
  listeners = new Map();

  constructor(value = '') { this.value = value; }
  add(option) { this.options.push(option); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  dispatch(type, event) { return this.listeners.get(type)(event); }
  setAttribute() {}
  querySelectorAll() { return []; }
}

test('the web panel guides choosing, practicing, changing settings and starting again', async (t) => {
  const controls = new Map(Object.entries({
    piece: new Control('scale'),
    mode: new Control('wait'),
    bpm: Object.assign(new Control('72'), { min: '40', max: '180' }),
  }));
  const get = (id) => {
    if (!controls.has(id)) controls.set(id, new Control());
    return controls.get(id);
  };
  const keyboard = new Control();
  let xrStatus;
  const ready = new Promise((resolve) => {
    Object.defineProperty(get('xr-status'), 'textContent', {
      get: () => xrStatus,
      set: (value) => { xrStatus = value; resolve(); },
    });
  });
  let sceneState;
  let sceneAction;
  let tracePoint;
  let relay;
  let fingertip;
  const pins = [];
  const sceneUrl = new URL('../src/xr-scene.js', import.meta.url).href;
  const sceneHook = registerHooks({
    load(url, context, nextLoad) {
      return url === sceneUrl
        ? { format: 'module', source: 'export const createScene = globalThis.testCreateScene;', shortCircuit: true }
        : nextLoad(url, context);
    },
  });
  const globals = {
    document: { getElementById: get },
    window: keyboard,
    WebSocket: class {
      static CONNECTING = 0;
      readyState = 0;

      constructor() {
        relay = this;
        queueMicrotask(() => {
          this.readyState = 1;
          this.onopen?.();
        });
      }
    },
    Option: class { constructor(label, value) { Object.assign(this, { label, value }); } },
    testCreateScene: (_container, _hud, anchor, callbacks) => {
      sceneState = callbacks.state;
      sceneAction = callbacks.action;
      tracePoint = callbacks.tracePoint;
      return {
        enter: async (aligning) => {
          anchor.base = { x: 0, y: 0.7, z: -0.7, yaw: 0 };
          anchor.setAligning(aligning);
        },
        pin: () => {
          pins.push(anchor.placement);
          anchor.setAligning(false);
          callbacks.tick();
        },
        calibrationFingertips: () => fingertip ? [{ ...fingertip, dy: -0.008 }] : [],
      };
    },
  };
  Object.defineProperty(navigator, 'xr', { configurable: true, value: { isSessionSupported: async () => true } });
  t.after(() => { delete navigator.xr; });
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  t.after(() => {
    sceneHook.deregister();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  Object.assign(globalThis, globals);
  await import('../src/main.js');
  await ready;

  const change = (id, value, type = 'change') => { get(id).value = value; get(id).dispatch(type); };
  const click = (id) => get(id).dispatch('click');
  const key = (code, tagName = 'DIV') => {
    const event = { code, target: { tagName } };
    keyboard.dispatch('keydown', event);
    keyboard.dispatch('keyup', event);
  };
  const state = () => get('practice-status').textContent;
  const label = () => {
    const webLabel = get('play').textContent;
    assert.equal(sceneState().playLabel, webLabel);
    return webLabel;
  };
  const stats = () => get('stats').textContent;

  change('piece', 'ode');
  assert.equal(label(), 'Start practice');
  assert.match(state(), /^Ready · Play the first note/);
  assert.equal(get('tempo').textContent, '84 BPM');
  key('KeyD', 'SELECT');
  assert.match(stats(), /^0 hits/);
  key('KeyD');
  assert.match(stats(), /^1 hits/);
  assert.match(state(), /^Practicing/);
  assert.equal(label(), 'Pause');

  click('play');
  assert.match(state(), /^Paused/);
  assert.equal(label(), 'Resume');
  change('bpm', '100', 'input');
  click('play');
  key('KeyD');
  assert.match(stats(), /^2 hits/);

  change('mode', 'flow');
  assert.match(state(), /^Ready .* two-beat count-in/);
  assert.match(stats(), /^0 hits/);
  click('play');
  assert.match(state(), /^Count-in/);
  click('restart');
  assert.equal(label(), 'Start practice');
  assert.match(state(), /^Ready .* two-beat count-in/);
  assert.equal(get('tempo').textContent, '100 BPM');
  click('play');
  assert.match(state(), /^Count-in/);

  change('mode', 'wait');
  change('piece', 'scale');
  for (const code of ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'J', 'H', 'G', 'F', 'D', 'S', 'A']) key('Key' + code);
  assert.equal(label(), 'Play again');
  assert.match(state(), /^Complete/);
  click('play');
  assert.equal(label(), 'Pause');
  assert.match(stats(), /^0 hits/);

  await click('enter');
  sceneAction('align');
  sceneAction('calibrate');
  assert.equal(sceneState().calibrationPrompt, '0 NOTES · PLAY ANY KEYS');
  assert.match(get('xr-status').textContent, /play any keys with any fingertip/i);
  const sendMidi = (status, midi) => {
    relay.onmessage({ data: JSON.stringify({ type: 'midi', data: [status, midi, 90] }) });
  };
  const playMidi = (midi) => {
    sendMidi(144, midi);
    assert.ok(sceneState().calibrationKeys.has(midi));
    sendMidi(128, midi);
    assert.ok(!sceneState().calibrationKeys.has(midi));
  };
  playMidi(36);
  assert.match(sceneState().calibrationPrompt, /^0 NOTES · LIFT FINGER AND TRY AGAIN/);
  sceneAction('lock');
  assert.equal(pins.length, 0);
  key('KeyZ');
  key('KeyZ');
  key('KeyA');
  assert.equal(sceneState().calibrationKeys.size, 0);
  assert.match(sceneState().calibrationPrompt, /^0 NOTES/);
  fingertip = { x: pianoKey(67).x + 0.3, y: 0.8, z: -1.1 };
  playMidi(67);
  assert.equal(sceneState().calibrationPrompt, '1 NOTE · PLAY WIDELY SPACED KEYS');
  for (const midi of [24, 48, 60, 72, 84, 96, 108]) {
    fingertip = { x: pianoKey(midi).x + 0.3, y: 0.8, z: -1.1 };
    playMidi(midi);
    assert.match(sceneState().calibrationPrompt, /FIT ±0 mm/);
    assert.equal(pins.length, 0);
  }
  assert.equal(sceneState().calibrationPrompt, '8 NOTES · FIT ±0 mm · CHECK DEPTH');
  sceneAction('lock');
  assert.equal(pins.length, 1);
  assert.ok(Math.abs(pins[0].x - 0.3) < 1e-12);
  assert.match(stats(), /^0 hits · 0 misses/);
  assert.equal(sceneState().placementStatus, 'FIT ±0 mm · CHECK DEPTH');

  sceneAction('align');
  sceneAction('step');
  sceneAction('up');
  assert.equal(sceneState().stepLabel, 'Step: Fine');
  sceneAction('lock');
  assert.equal(pins.length, 2);
  assert.ok(Math.abs(pins[1].y - pins[0].y - 0.005) < 1e-12);

  sceneAction('align');
  sceneAction('calibrate');
  for (const midi of [36, 48]) {
    fingertip = { x: pianoKey(midi).x - 0.2, y: 0.75, z: -1 };
    playMidi(midi);
  }
  sceneAction('lock');
  assert.equal(pins.length, 3);
  assert.ok(Math.abs(pins[2].x + 0.2) < 1e-12);
  assert.match(stats(), /^0 hits · 0 misses/);

  sceneAction('align');
  sceneAction('calibrate');
  for (const midi of [36, 48]) {
    fingertip = { x: pianoKey(midi).x, y: midi % 24 === 0 ? 0.77 : 0.73, z: -1 };
    playMidi(midi);
  }
  assert.equal(pins.length, 3);
  assert.equal(sceneState().aligning, true);
  assert.equal(sceneState().calibrationPrompt, '2 NOTES · FIT ±20 mm · CHECK DEPTH · PLAY MORE');
  sceneAction('reset-calibration');
  assert.equal(sceneState().calibrationPrompt, '0 NOTES · PLAY ANY KEYS');
  sceneAction('lock');
  assert.equal(pins.length, 3);
  playMidi(48);
  assert.equal(sceneState().calibrationPrompt, '1 NOTE · PLAY WIDELY SPACED KEYS');

  sceneAction('calibrate');
  sceneAction('trace-calibration');
  assert.equal(sceneState().calibrationMode, 'trace');
  assert.deepEqual(sceneState().tracePoints, []);
  assert.match(get('xr-status').textContent, /trace the edges of the keys with one fingertip/i);
  playMidi(60);
  assert.deepEqual(sceneState().tracePoints, []);
  sceneAction('lock');
  assert.equal(pins.length, 3);
  const viewer = { x: 0, y: 1.2, z: 0 };
  tracePoint({ x: -0.5, y: 0.75, z: -1 }, viewer);
  tracePoint({ x: 0.5, y: 0.75, z: -1 }, viewer);
  assert.equal(sceneState().calibrationPrompt, '1.00 m TRACED · LOCK & PIN');
  sceneAction('reset-trace');
  assert.equal(sceneState().calibrationPrompt, 'TRACE THE OUTLINE TO BEGIN');
  assert.deepEqual(sceneState().tracePoints, []);
  tracePoint({ x: -0.5, y: 0.75, z: -1 }, viewer);
  tracePoint({ x: 0.5, y: 0.75, z: -1 }, viewer);
  sceneAction('lock');
  assert.equal(pins.length, 4);
  assert.ok(Math.abs(pins[3].y - 0.75) < 1e-12);
  assert.equal(sceneState().placementStatus, 'TRACE ALIGNED');
  assert.equal(sceneState().tracePoints, null);
  assert.match(stats(), /^0 hits · 0 misses/);
});
