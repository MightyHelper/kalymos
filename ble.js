export const BLE_MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const BLE_MIDI_CHARACTERISTIC = '7772e5db-3868-4112-a1a9-f2669d106bf3';

function dataLength(status) {
  if (status < 0xf0) return [0xc0, 0xd0].includes(status & 0xf0) ? 1 : 2;
  return { 0xf1: 1, 0xf2: 2, 0xf3: 1 }[status] ?? 0;
}

// Splits one BLE MIDI packet (header, then timestamp-prefixed messages with optional running status) into plain MIDI messages.
export function parseBlePacket(bytes) {
  const out = [];
  if (bytes.length < 2 || !(bytes[0] & 0x80)) return out;
  let running = null;
  let sysex = null;
  let i = 1;
  while (i < bytes.length) {
    if (bytes[i] & 0x80) {
      i++;
      if (i >= bytes.length) break;
      const b = bytes[i];
      if (b & 0x80) {
        i++;
        if (b === 0xf7 && sysex) { out.push([...sysex, b]); sysex = null; continue; }
        if (b >= 0xf8) { out.push([b]); continue; }
        if (b === 0xf0) { sysex = [b]; continue; }
        running = b;
        if (b >= 0xf0) running = null;
        if (dataLength(b) === 0) { out.push([b]); continue; }
        const len = dataLength(b);
        const data = bytes.slice(i, i + len);
        if (data.length === len) out.push([b, ...data]);
        i += len;
        continue;
      }
    }
    if (sysex) { sysex.push(bytes[i++]); continue; }
    if (running === null) { i++; continue; }
    const len = dataLength(running);
    const data = bytes.slice(i, i + len);
    if (data.length === len) out.push([running, ...data]);
    i += len;
  }
  return out;
}

const STAGES = ['device', 'gatt', 'service', 'notify'];

function stageFix(stage, error) {
  const detail = error ? ` (${error.replace(/\.+$/, '')})` : '';
  if (stage === 'device') {
    if (/NotFound/.test(error ?? '')) {
      return `No device was chosen${detail}. If "WU-BT10 MIDI" was not in the list, power-cycle the adapter and piano, close Casio Music Space on other devices, then try again or use "Show all devices".`;
    }
    return error
      ? `The browser refused the Bluetooth chooser${detail}. Allow Bluetooth for this site, then tap "Connect WU-BT10" again.`
      : 'Tap "Connect WU-BT10" and pick "WU-BT10 MIDI" in the chooser.';
  }
  if (stage === 'gatt') return `Could not connect to the adapter${detail}. Close Casio Music Space and disconnect other phones/tablets (the WU-BT10 takes one MIDI connection), power-cycle it, then try again.`;
  if (stage === 'service') return `Connected, but the BLE MIDI service was not found${detail}. Pick the "WU-BT10 MIDI" entry, not "WU-BT10 AUDIO", then try again.`;
  return `Could not subscribe to MIDI notifications${detail}. Try again; if it repeats, this browser blocks the direct path.`;
}

export function evaluateBle(state) {
  const failedStage = state.error ? STAGES.indexOf(state.error.stage) : -1;
  const checks = [
    {
      label: 'Page served over HTTPS (secure context)',
      ok: state.secureContext,
      fix: 'Open the HTTPS URL. Web Bluetooth is blocked on plain http:// pages.',
    },
    {
      label: 'Browser exposes Web Bluetooth (navigator.bluetooth)',
      ok: state.apiAvailable,
      fix: 'This browser has no Web Bluetooth, so the direct bypass cannot run here. Report this result; the USB-to-computer relay is the fallback.',
    },
    {
      label: 'Bluetooth radio available',
      ok: state.radio !== false,
      fix: 'The browser reports no Bluetooth radio. Turn Bluetooth on in the headset settings, then reload.',
    },
    ...STAGES.map((stage, idx) => ({
      label: {
        device: 'WU-BT10 chosen in the Bluetooth chooser',
        gatt: 'Connected to the adapter (GATT)',
        service: 'BLE MIDI service and characteristic found',
        notify: 'Subscribed to MIDI notifications',
      }[stage],
      ok: state.progress > idx,
      pending: failedStage !== idx,
      fix: stageFix(stage, failedStage === idx ? state.error.message : null),
    })),
    { label: 'Note-on received (press a key)', ok: state.noteOns > 0, pending: true, fix: 'Press any key firmly.' },
    { label: 'Note-off received (release the key)', ok: state.noteOffs > 0, pending: true, fix: 'Release the key.' },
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
