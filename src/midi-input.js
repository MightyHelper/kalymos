import { parseMessage } from '../midi.js';
import { RELAY_URL, parseRelayMessage } from '../relay.js';

const keyboard = new Map([
  ['KeyA', 60], ['KeyW', 61], ['KeyS', 62], ['KeyE', 63], ['KeyD', 64],
  ['KeyF', 65], ['KeyT', 66], ['KeyG', 67], ['KeyY', 68], ['KeyH', 69],
  ['KeyU', 70], ['KeyJ', 71], ['KeyK', 72], ['KeyO', 73], ['KeyL', 74],
  ['KeyP', 75], ['Semicolon', 76],
]);

export function connectMidi({ noteOn, noteOff, status }) {
  let waitMs = 500;
  let relay = 'offline';
  let access;
  let midiError = false;
  let octave = 0;
  const ports = new Set();
  const held = new Map();
  const typing = new Map();

  function updateStatus() {
    const midi = ports.size ? ' · Web MIDI ready' : midiError ? ' · Web MIDI unavailable' : '';
    status(relay === 'streaming' ? 'Quest relay · piano connected' :
      (relay === 'offline' ? 'Typing keys' : 'Quest relay · ' + relay) + midi);
  }

  function receive(source, message) {
    const { note, velocity, type, channel = 1 } = message;
    if (type !== 'note-on' && type !== 'note-off') return;
    if (!held.has(source)) held.set(source, new Map());
    const notes = held.get(source);
    const id = channel * 128 + note;
    if (type === 'note-on') {
      if ([...held.values()].some((keys) => [...keys.values()].includes(note))) {
        notes.set(id, note);
        return;
      }
      notes.set(id, note);
      noteOn(note, velocity, performance.now());
    } else if (notes.delete(id) && ![...held.values()].some((keys) => [...keys.values()].includes(note))) {
      noteOff(note);
    }
  }

  function release(source) {
    const notes = held.get(source);
    if (!notes) return;
    held.delete(source);
    for (const note of new Set(notes.values())) {
      if (![...held.values()].some((keys) => [...keys.values()].includes(note))) noteOff(note);
    }
  }

  function setRelay(state) {
    relay = state;
    if (state === 'streaming') ports.forEach(release);
    else release('relay');
    updateStatus();
  }

  function connectRelay() {
    const retry = () => {
      setRelay('offline');
      setTimeout(connectRelay, waitMs);
      waitMs = Math.min(waitMs * 2, 8000);
    };
    let socket;
    try {
      socket = new WebSocket(RELAY_URL);
    } catch {
      retry();
      return;
    }
    socket.onopen = () => {
      waitMs = 500;
      setRelay('waiting for piano');
    };
    socket.onclose = retry;
    socket.onmessage = ({ data }) => {
      const message = parseRelayMessage(data);
      if (message.type === 'status') {
        if (message.state !== relay) setRelay(message.state);
      } else if (message.type === 'midi') {
        if (!message.test && relay !== 'streaming') setRelay('streaming');
        receive('relay', parseMessage(message.data));
      }
    };
  }

  function syncMidi() {
    const current = new Set(access.inputs.values());
    for (const port of ports) {
      if (current.has(port)) continue;
      port.onmidimessage = null;
      release(port);
      ports.delete(port);
    }
    for (const port of current) {
      if (ports.has(port)) continue;
      ports.add(port);
      port.onmidimessage = ({ data }) => {
        if (relay !== 'streaming') receive(port, parseMessage(data));
      };
    }
    updateStatus();
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable) return;
    const { code } = event;
    if (code === 'KeyZ' || code === 'KeyX') {
      octave = Math.min(2, Math.max(-2, octave + (code === 'KeyZ' ? -1 : 1)));
      return;
    }
    if (!keyboard.has(code) || typing.has(code)) return;
    const note = keyboard.get(code) + octave * 12;
    const alreadyHeld = [...typing.values()].includes(note);
    typing.set(code, note);
    if (!alreadyHeld) receive('typing', { type: 'note-on', note, velocity: 90 });
  });
  window.addEventListener('keyup', (event) => {
    const note = typing.get(event.code);
    if (typing.delete(event.code) && ![...typing.values()].includes(note)) {
      receive('typing', { type: 'note-off', note });
    }
  });
  window.addEventListener('blur', () => {
    typing.clear();
    release('typing');
  });
  connectRelay();
  updateStatus();

  return async function enableWebMidi() {
    try {
      access ??= await navigator.requestMIDIAccess();
      access.onstatechange = syncMidi;
      midiError = false;
      syncMidi();
      return true;
    } catch {
      midiError = true;
      updateStatus();
      return false;
    }
  };
}
