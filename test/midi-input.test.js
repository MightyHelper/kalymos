import assert from 'node:assert/strict';
import test from 'node:test';
import { connectMidi } from '../src/midi-input.js';

function fakeRelay() {
  const sockets = [];
  class Socket {
    static CONNECTING = 0;
    readyState = Socket.CONNECTING;
    closeCount = 0;

    constructor(url) {
      this.url = url;
      sockets.push(this);
    }

    open() {
      this.readyState = 1;
      this.onopen?.();
    }

    close() {
      this.readyState = 3;
      this.closeCount++;
      this.onclose?.();
    }

    send(message) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
  }
  return { Socket, sockets };
}

function setup(options) {
  const listeners = new Map();
  const messages = [];
  const changes = [];
  const statuses = [];
  const pedals = [];
  const inputs = new Map();
  const access = { inputs };
  const timers = new Map();
  const { Socket, sockets } = fakeRelay();
  const enableWebMidi = connectMidi({
    noteOn: (midi) => messages.push(['on', midi]),
    noteOff: (midi) => messages.push(['off', midi]),
    status: (status) => statuses.push(status),
    relayChange: (...change) => changes.push(change),
    pedal: (down) => pedals.push(down),
  }, {
    WebSocket: Socket,
    setTimeout: (run, delay) => {
      const id = Symbol();
      timers.set(id, { run, delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    connectTimeoutMs: 125,
    targetWindow: {
      addEventListener: (type, listener) => listeners.set(type, listener),
      navigator: { requestMIDIAccess: async () => access },
    },
    ...options,
  });
  return {
    messages, sockets, statuses, changes, pedals, inputs, access, enableWebMidi,
    delays: () => [...timers.values()].map(({ delay }) => delay),
    runTimer: () => {
      assert.equal(timers.size, 1);
      const [[id, { run }]] = timers;
      timers.delete(id);
      run();
    },
    key: (type, code, target = { tagName: 'BODY' }) => listeners.get(type)({ code, target }),
    blur: () => listeners.get('blur')(),
  };
}

test('typing notes works after clicking Play but not while editing a control', () => {
  const { key, messages } = setup();
  for (const target of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { isContentEditable: true }]) {
    key('keydown', 'KeyA', target);
    key('keyup', 'KeyA', target);
  }
  assert.deepEqual(messages, []);
  key('keydown', 'KeyA', { tagName: 'BUTTON' });
  key('keyup', 'KeyA', { tagName: 'INPUT' });
  assert.deepEqual(messages, [['on', 60], ['off', 60]]);
});

test('typing keys extend through E5 and octave shifts clamp to two octaves', () => {
  const { key, messages } = setup();
  const tap = (code) => { key('keydown', code); key('keyup', code); };
  tap('KeyO');
  tap('KeyL');
  tap('KeyP');
  tap('Semicolon');
  tap('KeyZ');
  tap('KeyA');
  tap('KeyZ');
  tap('KeyZ');
  tap('KeyA');
  for (let i = 0; i < 6; i++) tap('KeyX');
  tap('KeyA');
  assert.deepEqual(messages, [73, 74, 75, 76, 48, 36, 84].flatMap((note) => [['on', note], ['off', note]]));
});

test('octave changes preserve held notes until their keys are released or the window blurs', () => {
  const { key, blur, messages } = setup();
  key('keydown', 'KeyK');
  key('keydown', 'KeyX');
  key('keydown', 'KeyA');
  key('keyup', 'KeyK');
  assert.deepEqual(messages, [['on', 72]]);
  key('keyup', 'KeyA');
  key('keydown', 'KeyK');
  blur();
  key('keyup', 'KeyK');
  assert.deepEqual(messages, [['on', 72], ['off', 72], ['on', 84], ['off', 84]]);
});

test('a pending handshake times out and stale events do not disrupt the next socket', () => {
  const { sockets, delays, runTimer, statuses, changes, messages } = setup();
  assert.equal(sockets[0].url, 'ws://localhost:8765/');
  assert.deepEqual(statuses, ['Typing keys']);
  assert.deepEqual(delays(), [125]);
  const { onclose, onopen, onmessage } = sockets[0];
  runTimer();
  assert.equal(sockets[0].closeCount, 1);
  assert.equal(sockets[0].onclose, null);
  assert.equal(sockets[0].onopen, null);
  assert.equal(sockets[0].onmessage, null);
  assert.deepEqual(delays(), [500]);
  runTimer();
  sockets[1].open();
  sockets[1].send({ type: 'status', state: 'streaming' });
  onclose();
  onopen();
  onmessage({ data: '{"type":"midi","data":[144,60,100]}' });
  assert.deepEqual(delays(), []);
  assert.deepEqual(messages, []);
  assert.deepEqual(changes, [['waiting for piano', 'offline'], ['streaming', 'waiting for piano']]);
  assert.equal(statuses.at(-1), 'Quest relay · piano connected');
});

test('socket close clears its deadline, and reconnecting remains visible during a failed retry', () => {
  const { sockets, delays, runTimer, statuses, changes, messages } = setup();
  sockets[0].open();
  sockets[0].send({ type: 'status', state: 'streaming' });
  sockets[0].send({ type: 'midi', data: [144, 60, 100] });
  sockets[0].close();
  assert.deepEqual(messages, [['on', 60], ['off', 60]]);
  assert.equal(statuses.at(-1), 'Quest relay · reconnecting');
  assert.deepEqual(changes.at(-1), ['reconnecting', 'streaming']);
  runTimer();
  sockets[1].close();
  assert.deepEqual(delays(), [1000]);
  assert.equal(statuses.at(-1), 'Quest relay · reconnecting');
  runTimer();
  sockets[2].open();
  sockets[2].send({ type: 'status', state: 'streaming' });
  assert.deepEqual(delays(), []);
  assert.equal(statuses.at(-1), 'Quest relay · piano connected');
});

test('constructor failures keep typing available and cap retry backoff', () => {
  const { delays, runTimer, statuses } = setup({
    WebSocket: class { constructor() { throw new Error('relay unavailable'); } },
  });
  for (const delay of [500, 1000, 2000, 4000, 8000, 8000]) {
    assert.deepEqual(delays(), [delay]);
    runTimer();
  }
  assert.deepEqual(statuses, ['Typing keys']);
});

test('test frames neither establish a MIDI stream nor affect a real held note', () => {
  const { sockets, changes, messages } = setup();
  const [socket] = sockets;
  socket.open();
  socket.send({ type: 'status', state: 'scanning' });
  socket.send({ type: 'midi', data: [144, 60, 100], test: true });
  socket.send({ type: 'midi', data: [128, 60, 0], test: true });
  assert.deepEqual(changes.at(-1), ['scanning', 'waiting for piano']);
  assert.deepEqual(messages, []);
  socket.send({ type: 'midi', data: [144, 60, 100] });
  socket.send({ type: 'midi', data: [128, 60, 0], test: true });
  assert.deepEqual(changes.at(-1), ['streaming', 'scanning']);
  assert.deepEqual(messages, [['on', 60]]);
  socket.send({ type: 'midi', data: [144, 60, 0] });
  assert.deepEqual(messages, [['on', 60], ['off', 60]]);
});

test('CC64 uses the pedal threshold, ignores other controllers, and releases on BLE or socket loss', () => {
  const { sockets, pedals, messages } = setup();
  const [socket] = sockets;
  socket.open();
  for (const data of [[176, 66, 127], [176, 64, 63], [176, 64, 64], [176, 64, 127]]) {
    socket.send({ type: 'midi', data });
  }
  assert.deepEqual(pedals, [true]);
  for (const data of [[144, 64, 100], [128, 64, 0], [144, 64, 100], [144, 64, 0]]) {
    socket.send({ type: 'midi', data });
  }
  assert.deepEqual(messages, [['on', 64], ['off', 64], ['on', 64], ['off', 64]]);
  socket.send({ type: 'status', state: 'disconnected' });
  assert.deepEqual(pedals, [true, false]);
  socket.send({ type: 'midi', data: [176, 64, 127] });
  socket.send({ type: 'midi', data: [176, 64, 63] });
  socket.send({ type: 'midi', data: [176, 64, 64] });
  socket.close();
  assert.deepEqual(pedals, [true, false, true, false, true, false]);
});

test('only the last sustaining MIDI source to lift or disconnect clears the aggregate pedal', async () => {
  const { sockets, pedals, inputs, access, enableWebMidi } = setup();
  const first = {};
  const second = {};
  inputs.set('first', first);
  inputs.set('second', second);
  assert.equal(await enableWebMidi(), true);
  first.onmidimessage({ data: [176, 64, 64] });
  second.onmidimessage({ data: [176, 64, 127] });
  inputs.delete('first');
  access.onstatechange();
  assert.deepEqual(pedals, [true]);
  sockets[0].open();
  sockets[0].send({ type: 'status', state: 'streaming' });
  assert.deepEqual(pedals, [true, false]);
  second.onmidimessage({ data: [176, 64, 127] });
  assert.deepEqual(pedals, [true, false]);
});

test('practice freezes Flow on relay loss and continues from the same place only after Resume', async (t) => {
  class Element {
    listeners = new Map();
    add() {}
    querySelectorAll() { return []; }
    setAttribute() {}
    addEventListener(type, listener) { this.listeners.set(type, listener); }
    fire(type) { this.listeners.get(type)(); }
  }
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const { Socket, sockets } = fakeRelay();
  const globals = {
    window: { addEventListener() {} },
    document: { getElementById: element },
    Option: class {},
    WebSocket: Socket,
  };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    });
  }
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  element('piece').value = 'scale';
  element('mode').value = 'flow';
  Object.assign(element('bpm'), { min: '40', max: '180' });
  await import('../src/main.js');
  const [socket] = sockets;
  socket.open();
  socket.send({ type: 'status', state: 'streaming' });
  element('play').fire('click');
  now = 1667;
  socket.send({ type: 'midi', data: [144, 60, 100] });
  assert.match(element('stats').textContent, /^1 hits · 0 misses/);
  assert.equal(element('play').textContent, 'Pause');
  socket.send({ type: 'status', state: 'disconnected' });
  assert.equal(element('play').textContent, 'Resume');

  now = 6000;
  socket.send({ type: 'status', state: 'streaming' });
  socket.send({ type: 'midi', data: [144, 62, 100] });
  socket.send({ type: 'midi', data: [128, 62, 0] });
  assert.match(element('stats').textContent, /^1 hits · 0 misses/);
  assert.equal(element('play').textContent, 'Resume');
  element('play').fire('click');
  now += 833;
  socket.send({ type: 'midi', data: [144, 62, 100] });
  assert.match(element('stats').textContent, /^2 hits · 0 misses/);
  socket.send({ type: 'midi', data: [176, 64, 64] });
  assert.equal(element('midi-status').textContent, 'Quest relay · piano connected · Sustain');
  socket.send({ type: 'status', state: 'disconnected' });
  assert.equal(element('midi-status').textContent, 'Quest relay · disconnected');
  await new Promise(setImmediate);
});
