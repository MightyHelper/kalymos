const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(note) {
  return `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
}

export function parseMessage(data) {
  const [status = 0, d1 = 0, d2 = 0] = data;
  if (status >= 0xf0) {
    const names = { 0xf8: 'clock', 0xfe: 'active-sensing', 0xf0: 'sysex' };
    return { type: names[status] ?? 'system', status };
  }
  const kind = status & 0xf0;
  const channel = (status & 0x0f) + 1;
  if (kind === 0x90 && d2 > 0) {
    return { type: 'note-on', channel, note: d1, velocity: d2, name: noteName(d1) };
  }
  if (kind === 0x80 || kind === 0x90) {
    return { type: 'note-off', channel, note: d1, velocity: d2, name: noteName(d1) };
  }
  if (kind === 0xb0) {
    const label = { 64: 'sustain', 66: 'sostenuto', 67: 'soft' }[d1];
    return { type: 'control-change', channel, controller: d1, value: d2, label };
  }
  if (kind === 0xc0) return { type: 'program-change', channel, program: d1 };
  if (kind === 0xe0) return { type: 'pitch-bend', channel, value: ((d2 << 7) | d1) - 8192 };
  return { type: 'other', channel, status };
}

const CASIO_PATTERN = /wu-?bt10|casio|px-?s/i;

export function isCasio(port) {
  return CASIO_PATTERN.test(`${port.name ?? ''} ${port.manufacturer ?? ''}`);
}

function accessFix(error) {
  if (!error) return 'Tap "Request MIDI access" and allow it in the browser prompt.';
  const detail = `(${error.replace(/\.+$/, '')})`;
  if (/NotAllowed|Security/.test(error)) {
    return `Permission was blocked ${detail}. Allow MIDI in the site permissions (lock icon next to the URL), then tap "Request MIDI access" again.`;
  }
  return `The browser could not start its MIDI system ${detail}. Fully close and reopen the browser, then try again; if it repeats, use the USB-to-computer relay fallback.`;
}

export function evaluate(state) {
  const checks = [
    {
      id: 'secure',
      label: 'Page served over HTTPS (secure context)',
      ok: state.secureContext,
      fix: 'Open the HTTPS URL. Web MIDI is blocked on plain http:// pages.',
    },
    {
      id: 'api',
      label: 'Browser exposes Web MIDI (navigator.requestMIDIAccess)',
      ok: state.apiAvailable,
      fix: 'This browser has no Web MIDI. Update Meta Quest Browser, then reload. If it is still missing, use the USB-to-computer relay fallback.',
    },
    {
      id: 'access',
      label: 'MIDI access granted',
      ok: state.access === 'granted',
      pending: state.access === 'idle' || state.access === 'requesting',
      fix: accessFix(state.accessError),
    },
    {
      id: 'inputs',
      label: 'At least one MIDI input detected',
      ok: state.inputs.length > 0,
      fix: 'Do not pair BLE MIDI in the headset Bluetooth settings: disconnect/forget "WU-BT10 AUDIO" there (FUNCTION+C#1 only exposes audio). Make sure no phone or tablet holds the adapter, power-cycle the piano and WU-BT10, then tap "Request MIDI access" or "Rescan". If "WU-BT10 MIDI" still does not appear, Quest Browser may not expose BLE MIDI: report that.',
    },
    {
      id: 'note-on',
      label: 'Note-on received (press a key)',
      ok: state.noteOns > 0,
      pending: true,
      fix: 'Press any key firmly. If an input is listed but nothing arrives, power-cycle the piano and WU-BT10, then tap "Rescan".',
    },
    {
      id: 'note-off',
      label: 'Note-off received (release the key)',
      ok: state.noteOffs > 0,
      pending: true,
      fix: 'Release the key. Note-offs can arrive as note-on with velocity 0; both count.',
    },
  ];
  let blocked = false;
  for (const check of checks) {
    check.status = blocked ? 'waiting' : check.ok ? 'pass' : check.pending ? 'waiting' : 'fail';
    if (!check.ok) blocked = true;
  }
  const failed = checks.find((c) => c.status === 'fail');
  const verdict = checks.every((c) => c.ok) ? 'pass' : failed ? 'fail' : 'waiting';
  return { checks, verdict, nextFix: (failed ?? checks.find((c) => !c.ok))?.fix ?? null };
}
