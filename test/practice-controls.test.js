import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

class Control {
  options = [];
  listeners = new Map();

  constructor(value = '') { this.value = value; }
  add(option) { this.options.push(option); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  dispatch(type, event) { this.listeners.get(type)(event); }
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
  const ready = new Promise((resolve) => {
    Object.defineProperty(get('xr-status'), 'textContent', { set: resolve });
  });
  let sceneState;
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
        queueMicrotask(() => {
          this.readyState = 1;
          this.onopen?.();
        });
      }
    },
    Option: class { constructor(label, value) { Object.assign(this, { label, value }); } },
    testCreateScene: (_container, _hud, _anchor, callbacks) => { sceneState = callbacks.state; },
  };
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
});
