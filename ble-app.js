const q = new URL(import.meta.url).search;
const { BLE_MIDI_CHARACTERISTIC, BLE_MIDI_SERVICE, evaluateBle, parseBlePacket } = await import(`./ble.js${q}`);
const { parseMessage } = await import(`./midi.js${q}`);

const $ = (id) => document.getElementById(id);
const state = {
  secureContext: window.isSecureContext,
  apiAvailable: !!navigator.bluetooth,
  radio: null,
  busy: false,
  progress: 0,
  error: null,
  noteOns: 0,
  noteOffs: 0,
};
let device = null;
let characteristic = null;
const logLines = [];

function log(text, cls) {
  const t = new Date().toISOString().slice(11, 23);
  const span = document.createElement('span');
  span.className = cls;
  span.textContent = `${t}  ${text}`;
  logLines.unshift(span);
  logLines.length = Math.min(logLines.length, 200);
  $('ble-log').replaceChildren(...logLines.flatMap((s, i) => (i ? ['\n', s] : [s])));
}

function render() {
  const { checks, verdict, nextFix } = evaluateBle(state);
  $('ble-verdict-box').className = verdict;
  $('ble-badge').textContent = verdict.toUpperCase();
  $('ble-verdict-text').textContent = {
    pass: 'Direct Bluetooth MIDI works on this device.',
    fail: 'The direct Bluetooth path is blocked. Fix the first failing step.',
    waiting: state.progress === 4 ? 'Press and release a key on the piano.' : 'Tap “Connect WU-BT10” to start.',
  }[verdict];
  $('ble-next').textContent = verdict === 'pass' || !nextFix ? '' : `Next: ${nextFix}`;
  $('ble-checks').replaceChildren(...checks.map((c) => {
    const li = document.createElement('li');
    li.className = c.status;
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.textContent = c.status.toUpperCase();
    const body = document.createElement('span');
    body.textContent = c.label;
    if (c.status === 'fail') {
      const fix = document.createElement('span');
      fix.className = 'fix';
      fix.textContent = c.fix;
      body.append(document.createElement('br'), fix);
    }
    li.append(mark, body);
    return li;
  }));
  const usable = state.secureContext && state.apiAvailable && !state.busy;
  $('ble-connect').disabled = !usable;
  $('ble-any').disabled = !usable;
  $('ble-disconnect').disabled = !device;
  $('ble-device').textContent = device ? `${device.name || '(unnamed)'} · ${device.gatt?.connected ? 'connected' : 'not connected'}` : 'No device.';
  $('ble-counts').textContent = `note-on ${state.noteOns} · note-off ${state.noteOffs}`;
}

function onPacket(event) {
  const bytes = [...new Uint8Array(event.target.value.buffer)];
  for (const data of parseBlePacket(bytes)) {
    const msg = parseMessage(data);
    if (msg.type === 'note-on') {
      state.noteOns++;
      log(`NOTE ON   ${msg.name.padEnd(4)} #${msg.note} vel ${msg.velocity} ch ${msg.channel}`, 'on');
    } else if (msg.type === 'note-off') {
      state.noteOffs++;
      log(`NOTE OFF  ${msg.name.padEnd(4)} #${msg.note} vel ${msg.velocity} ch ${msg.channel}`, 'off');
    } else if (msg.type !== 'clock' && msg.type !== 'active-sensing') {
      log(`${msg.type.toUpperCase().padEnd(9)} ${data.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`, 'cc');
    }
  }
  render();
}

function onDisconnected() {
  log('DISCONNECTED', 'cc');
  characteristic = null;
  state.progress = Math.min(state.progress, 1);
  state.error = { stage: 'gatt', message: 'Device disconnected' };
  render();
}

async function step(stage, fn) {
  try {
    const result = await fn();
    state.progress++;
    log(`OK        ${stage}`, 'cc');
    render();
    return result;
  } catch (err) {
    state.error = { stage, message: `${err.name}: ${err.message}` };
    log(`FAILED    ${stage}: ${state.error.message}`, 'cc');
    throw err;
  }
}

async function connect(acceptAll) {
  disconnect();
  Object.assign(state, { busy: true, progress: 0, error: null, noteOns: 0, noteOffs: 0 });
  render();
  try {
    device = await step('device', () => navigator.bluetooth.requestDevice(acceptAll
      ? { acceptAllDevices: true, optionalServices: [BLE_MIDI_SERVICE] }
      : { filters: [{ services: [BLE_MIDI_SERVICE] }, { namePrefix: 'WU-BT10' }], optionalServices: [BLE_MIDI_SERVICE] }));
    device.addEventListener('gattserverdisconnected', onDisconnected);
    const server = await step('gatt', () => device.gatt.connect());
    characteristic = await step('service', async () => (await server.getPrimaryService(BLE_MIDI_SERVICE)).getCharacteristic(BLE_MIDI_CHARACTERISTIC));
    characteristic.addEventListener('characteristicvaluechanged', onPacket);
    await step('notify', async () => {
      await characteristic.startNotifications();
      await characteristic.readValue().catch(() => {});
    });
  } catch {
    // The failing stage is recorded in state.error and shown in the checklist.
  } finally {
    state.busy = false;
    render();
  }
}

function disconnect() {
  if (!device) return;
  device.removeEventListener('gattserverdisconnected', onDisconnected);
  characteristic?.removeEventListener('characteristicvaluechanged', onPacket);
  if (device.gatt?.connected) device.gatt.disconnect();
  device = characteristic = null;
  state.progress = 0;
  render();
}

$('ble-connect').onclick = () => connect(false);
$('ble-any').onclick = () => connect(true);
$('ble-disconnect').onclick = disconnect;
navigator.bluetooth?.getAvailability?.().then((ok) => { state.radio = ok; render(); }).catch(() => {});
render();
