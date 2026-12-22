import { parseMessage } from '../midi.js';
import { RELAY_URL, parseRelayMessage } from '../relay.js';

const keyboard = new Map([
  ['KeyA', 60], ['KeyW', 61], ['KeyS', 62], ['KeyE', 63], ['KeyD', 64],
  ['KeyF', 65], ['KeyT', 66], ['KeyG', 67], ['KeyY', 68], ['KeyH', 69],
  ['KeyU', 70], ['KeyJ', 71], ['KeyK', 72], ['KeyO', 73], ['KeyL', 74],
  ['KeyP', 75], ['Semicolon', 76],
]);

export function connectMidi({ noteOn, noteOff, status, relayChange, pedal }, {
  WebSocket: Socket = globalThis.WebSocket,
  setTimeout: schedule = globalThis.setTimeout,
  clearTimeout: cancel = globalThis.clearTimeout,
  connectTimeoutMs = 3000,
  targetWindow = globalThis.window,
} = {}) {
  let waitMs = 500;
  let relay = 'offline';
  let relayConnected = false;
  let access;
  let midiError = false;
  let octave = 0;
  const ports = new Set();
  const held = new Map();
  const sustain = new Set();
  const typing = new Map();

  function updateStatus() {
    const midi = ports.size ? ' · Web MIDI ready' : midiError ? ' · Web MIDI unavailable' : '';
    status(relay === 'streaming' ? 'Quest relay · piano connected' :
      (relay === 'offline' ? 'Typing keys' : 'Quest relay · ' + relay) + midi);
  }

  function setPedal(source, down) {
    const wasDown = sustain.size > 0;
    if (down) sustain.add(source);
    else sustain.delete(source);
    const isDown = sustain.size > 0;
    if (wasDown !== isDown) pedal?.(isDown);
  }

  function receive(source, message) {
    const { note, velocity, type, channel = 1 } = message;
    if (type === 'control-change' && message.controller === 64) {
      setPedal(source, message.value >= 64);
      return;
    }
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
      noteOn(note, velocity, performance.now(), source !== 'typing');
    } else if (notes.delete(id) && ![...held.values()].some((keys) => [...keys.values()].includes(note))) {
      noteOff(note);
    }
  }

  function release(source) {
    setPedal(source, false);
    const notes = held.get(source);
    if (!notes) return;
    held.delete(source);
    for (const note of new Set(notes.values())) {
      if (![...held.values()].some((keys) => [...keys.values()].includes(note))) noteOff(note, { forced: true });
    }
  }

  function setRelay(state) {
    if (state === relay) return;
    const previous = relay;
    relay = state;
    if (state === 'streaming') ports.forEach(release);
    else release('relay');
    updateStatus();
    relayChange?.(state, previous);
  }

  function connectRelay() {
    let socket;
    let handshake;
    let finished = false;
    const clearHandshake = () => {
      if (handshake !== undefined) cancel(handshake);
      handshake = undefined;
    };
    const retry = (closeSocket = false) => {
      if (finished) return;
      finished = true;
      clearHandshake();
      if (socket) {
        socket.onopen = socket.onclose = socket.onmessage = null;
        if (closeSocket) socket.close();
      }
      setRelay(relayConnected ? 'reconnecting' : 'offline');
      schedule(connectRelay, waitMs);
      waitMs = Math.min(waitMs * 2, 8000);
    };
    try {
      socket = new Socket(RELAY_URL);
    } catch {
      retry();
      return;
    }
    socket.onopen = () => {
      if (finished) return;
      clearHandshake();
      relayConnected = true;
      waitMs = 500;
      setRelay('waiting for piano');
    };
    socket.onclose = () => retry();
    socket.onmessage = ({ data }) => {
      if (finished) return;
      const message = parseRelayMessage(data);
      if (message.type === 'status') {
        setRelay(message.state);
      } else if (message.type === 'midi' && !message.test) {
        if (relay !== 'streaming') setRelay('streaming');
        receive('relay', parseMessage(message.data));
      }
    };
    handshake = schedule(() => {
      if (socket.readyState === Socket.CONNECTING) retry(true);
    }, connectTimeoutMs);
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

  targetWindow.addEventListener('keydown', (event) => {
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
  targetWindow.addEventListener('keyup', (event) => {
    const note = typing.get(event.code);
    if (typing.delete(event.code) && ![...typing.values()].includes(note)) {
      receive('typing', { type: 'note-off', note });
    }
  });
  targetWindow.addEventListener('blur', () => {
    typing.clear();
    release('typing');
  });
  connectRelay();
  updateStatus();

  return async function enableWebMidi() {
    try {
      access ??= await targetWindow.navigator.requestMIDIAccess();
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
