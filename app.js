const { evaluate, isCasio, parseMessage } = await import(`./midi.js${new URL(import.meta.url).search}`);

const $ = (id) => document.getElementById(id);
const state = {
  secureContext: window.isSecureContext,
  apiAvailable: typeof navigator.requestMIDIAccess === 'function',
  access: 'idle',
  accessError: null,
  inputs: [],
  noteOns: 0,
  noteOffs: 0,
  other: 0,
};
let midi = null;
const held = new Set();
const logLines = [];

const FIRST_KEY = 21;
const keyEls = [];
for (let n = FIRST_KEY; n <= 108; n++) {
  const el = document.createElement('div');
  if ([1, 3, 6, 8, 10].includes(n % 12)) el.className = 'black';
  $('keys').append(el);
  keyEls.push(el);
}

function render() {
  const { checks, verdict, nextFix } = evaluate(state);
  $('verdict-box').className = verdict;
  $('badge').textContent = verdict.toUpperCase();
  $('verdict-text').textContent = {
    pass: 'MIDI works end to end on this device.',
    fail: 'Something is blocking MIDI. Fix the first failing step.',
    waiting: state.access === 'granted' ? 'Press and release a key on the piano.' : 'Tap “Request MIDI access” to start.',
  }[verdict];
  $('next').textContent = verdict === 'pass' ? '' : nextFix ? `Next: ${nextFix}` : '';
  $('checks').replaceChildren(...checks.map((c) => {
    const li = document.createElement('li');
    li.className = c.status;
    li.innerHTML = `<span class="mark">${c.status.toUpperCase()}</span><span><span class="label"></span>${c.status === 'fail' ? '<br><span class="fix"></span>' : ''}</span>`;
    li.querySelector('.label').textContent = c.label;
    if (c.status === 'fail') li.querySelector('.fix').textContent = c.fix;
    return li;
  }));
  $('request').disabled = !state.apiAvailable || state.access === 'requesting';
  $('rescan').disabled = state.access !== 'granted';
  $('counts').textContent = `note-on ${state.noteOns} · note-off ${state.noteOffs} · other ${state.other}`;
  keyEls.forEach((el, i) => el.classList.toggle('on', held.has(i + FIRST_KEY)));
}

function renderInputs() {
  const rows = state.inputs.map((p) => {
    const tr = document.createElement('tr');
    if (isCasio(p)) tr.className = 'casio';
    for (const v of [p.name || '(unnamed)', p.manufacturer || '—', p.state, p.connection]) {
      const td = document.createElement('td');
      td.textContent = v;
      tr.append(td);
    }
    return tr;
  });
  if (!rows.length) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="4" class="empty">${state.access === 'granted' ? 'No inputs detected.' : 'No access yet.'}</td>`;
    rows.push(tr);
  }
  $('inputs').replaceChildren(...rows);
}

function log(text, cls) {
  const t = new Date().toISOString().slice(11, 23);
  logLines.unshift(`<span class="${cls}">${t}  ${text}</span>`);
  logLines.length = Math.min(logLines.length, 200);
  $('log').innerHTML = logLines.join('\n');
}

function escape(s) {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function onMessage(event) {
  const msg = parseMessage(event.data);
  const src = escape(event.target?.name || '?');
  if (msg.type === 'note-on') {
    state.noteOns++;
    held.add(msg.note);
    log(`NOTE ON   ${msg.name.padEnd(4)} #${msg.note} vel ${msg.velocity} ch ${msg.channel}  [${src}]`, 'on');
  } else if (msg.type === 'note-off') {
    state.noteOffs++;
    held.delete(msg.note);
    log(`NOTE OFF  ${msg.name.padEnd(4)} #${msg.note} vel ${msg.velocity} ch ${msg.channel}  [${src}]`, 'off');
  } else if (msg.type === 'clock' || msg.type === 'active-sensing') {
    return;
  } else {
    state.other++;
    const detail = msg.type === 'control-change' ? `${msg.label ?? `cc${msg.controller}`} = ${msg.value}` : [...event.data].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    log(`${msg.type.toUpperCase().padEnd(9)} ${detail}  [${src}]`, 'cc');
  }
  render();
}

function refreshInputs() {
  state.inputs = [...midi.inputs.values()];
  for (const input of state.inputs) input.onmidimessage = onMessage;
  renderInputs();
  render();
}

async function requestAccess() {
  state.access = 'requesting';
  state.accessError = null;
  render();
  if (midi) {
    midi.onstatechange = null;
    for (const input of midi.inputs.values()) input.onmidimessage = null;
  }
  try {
    midi = await navigator.requestMIDIAccess({ sysex: false });
    state.access = 'granted';
    midi.onstatechange = (e) => {
      log(`PORT      ${escape(e.port.name || '?')} ${e.port.type} ${e.port.state}/${e.port.connection}`, 'cc');
      refreshInputs();
    };
    refreshInputs();
  } catch (err) {
    state.access = 'denied';
    state.accessError = `${err.name}: ${err.message}`;
    render();
  }
}

$('request').onclick = requestAccess;
$('rescan').onclick = requestAccess;
$('reset').onclick = () => {
  state.noteOns = state.noteOffs = state.other = 0;
  held.clear();
  logLines.length = 0;
  $('log').innerHTML = '<span class="empty">Press a key on the piano.</span>';
  render();
};
$('reload').onclick = (e) => {
  e.preventDefault();
  location.href = `${location.pathname}?t=${Date.now()}`;
};
fetch('https://api.github.com/repos/MightyHelper/kalymos/commits/main')
  .then((r) => r.json())
  .then((c) => {
    const mins = Math.round((Date.now() - Date.parse(c.commit.committer.date)) / 60000);
    $('build').textContent = `${c.sha.slice(0, 7)} · ${mins} min ago`;
  })
  .catch(() => { $('build').textContent = 'unknown'; });
$('ua').textContent = navigator.userAgent;
render();
import(`./ble-app.js${new URL(import.meta.url).search}`);
import(`./relay-app.js${new URL(import.meta.url).search}`);
