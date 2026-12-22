const q = new URL(import.meta.url).search;
const { RELAY_URL, evaluateRelay, parseRelayMessage } = await import(`./relay.js${q}`);
const { parseMessage } = await import(`./midi.js${q}`);

const $ = (id) => document.getElementById(id);
const state = { socket: 'idle', relayState: 'idle', relayDevice: '', relayDetail: '', noteOns: 0, noteOffs: 0 };
let ws = null;
const logLines = [];

function log(text, cls) {
  const t = new Date().toISOString().slice(11, 23);
  const span = document.createElement('span');
  span.className = cls;
  span.textContent = `${t}  ${text}`;
  logLines.unshift(span);
  logLines.length = Math.min(logLines.length, 200);
  $('relay-log').replaceChildren(...logLines.flatMap((s, i) => (i ? ['\n', s] : [s])));
}

function render() {
  const { checks, verdict, nextFix } = evaluateRelay(state);
  $('relay-verdict-box').className = verdict;
  $('relay-badge').textContent = verdict.toUpperCase();
  $('relay-verdict-text').textContent = {
    pass: 'The Quest relay app delivers piano MIDI to this page.',
    fail: 'The relay path is blocked. Fix the first failing step.',
    waiting: state.relayState === 'streaming' ? 'Press and release a key on the piano.' : state.socket === 'idle' ? 'Tap “Connect relay” to start.' : 'Waiting for the relay app…',
  }[verdict];
  $('relay-next').textContent = verdict === 'pass' || !nextFix ? '' : `Next: ${nextFix}`;
  $('relay-checks').replaceChildren(...checks.map((c) => {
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
  $('relay-connect').disabled = state.socket === 'connecting' || state.socket === 'open';
  $('relay-disconnect').disabled = !ws;
  $('relay-device').textContent = `Relay: ${state.relayState}${state.relayDevice ? ` · ${state.relayDevice}` : ''}`;
  $('relay-counts').textContent = `note-on ${state.noteOns} · note-off ${state.noteOffs}`;
}

function onMidi(data, test) {
  const msg = parseMessage(data);
  const tag = test ? '  (test note)' : '';
  if (msg.type === 'note-on') {
    if (!test) state.noteOns++;
    log(`NOTE ON   ${msg.name.padEnd(4)} #${msg.note} vel ${msg.velocity} ch ${msg.channel}${tag}`, 'on');
  } else if (msg.type === 'note-off') {
    if (!test) state.noteOffs++;
    log(`NOTE OFF  ${msg.name.padEnd(4)} #${msg.note} vel ${msg.velocity} ch ${msg.channel}${tag}`, 'off');
  } else if (msg.type !== 'clock' && msg.type !== 'active-sensing') {
    log(`${msg.type.toUpperCase().padEnd(9)} ${data.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`, 'cc');
  }
}

function connect() {
  disconnect();
  Object.assign(state, { socket: 'connecting', relayState: 'idle', relayDevice: '', relayDetail: '', noteOns: 0, noteOffs: 0 });
  render();
  const socket = new WebSocket(RELAY_URL);
  ws = socket;
  socket.onopen = () => {
    state.socket = 'open';
    log(`OPEN      ${RELAY_URL}`, 'cc');
    render();
  };
  socket.onclose = (e) => {
    if (ws !== socket) return;
    ws = null;
    state.socket = 'closed';
    state.relayState = 'idle';
    log(`CLOSED    code ${e.code}`, 'cc');
    render();
  };
  socket.onmessage = (e) => {
    const msg = parseRelayMessage(e.data);
    if (msg.type === 'status') {
      Object.assign(state, { relayState: msg.state, relayDevice: msg.device, relayDetail: msg.detail });
      log(`RELAY     ${msg.state}${msg.device ? ` ${msg.device}` : ''}${msg.detail ? `: ${msg.detail}` : ''}`, 'cc');
    } else if (msg.type === 'midi') {
      onMidi(msg.data, msg.test);
    }
    render();
  };
}

function disconnect() {
  if (!ws) return;
  const socket = ws;
  ws = null;
  socket.close();
  Object.assign(state, { socket: 'idle', relayState: 'idle' });
  render();
}

$('relay-connect').onclick = connect;
$('relay-disconnect').onclick = disconnect;
render();
