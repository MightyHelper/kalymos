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
