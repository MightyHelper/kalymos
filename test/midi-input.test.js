import assert from 'node:assert/strict';
import test from 'node:test';
import { connectMidi } from '../src/midi-input.js';

function setup(t) {
  const listeners = new Map();
  const messages = [];
  const socket = globalThis.WebSocket;
  globalThis.WebSocket = class {};
  globalThis.window = { addEventListener: (type, listener) => listeners.set(type, listener) };
  t.after(() => {
    globalThis.WebSocket = socket;
    delete globalThis.window;
  });
  connectMidi({
    noteOn: (midi) => messages.push(['on', midi]),
    noteOff: (midi) => messages.push(['off', midi]),
    status: () => {},
  });
  return {
    messages,
    key: (type, code, target = { tagName: 'BODY' }) => listeners.get(type)({ code, target }),
    blur: () => listeners.get('blur')(),
  };
}

test('typing notes works after clicking Play but not while editing a control', (t) => {
  const { key, messages } = setup(t);
  for (const target of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { isContentEditable: true }]) {
    key('keydown', 'KeyA', target);
    key('keyup', 'KeyA', target);
  }
  assert.deepEqual(messages, []);
  key('keydown', 'KeyA', { tagName: 'BUTTON' });
  key('keyup', 'KeyA', { tagName: 'INPUT' });
  assert.deepEqual(messages, [['on', 60], ['off', 60]]);
});

test('typing keys extend through E5 and octave shifts clamp to two octaves', (t) => {
  const { key, messages } = setup(t);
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

test('octave changes preserve held notes until their keys are released or the window blurs', (t) => {
  const { key, blur, messages } = setup(t);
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
