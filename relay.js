export const RELAY_URL = 'ws://127.0.0.1:8765/';

// Parses one JSON line from the Quest relay app; anything unexpected becomes { type: 'invalid' }.
export function parseRelayMessage(text) {
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    return { type: 'invalid' };
  }
  if (msg?.type === 'status' && typeof msg.state === 'string') {
    return { type: 'status', state: msg.state, device: msg.device ?? '', detail: msg.detail ?? '' };
  }
  if (msg?.type === 'midi' && Array.isArray(msg.data) && msg.data.length && msg.data.every((b) => Number.isInteger(b) && b >= 0 && b < 256)) {
    return { type: 'midi', data: msg.data, test: msg.test === true };
  }
  return { type: 'invalid' };
}

const RELAY_PENDING = ['idle', 'scanning', 'connecting', 'connected'];

function relayFix(state) {
  const detail = state.relayDetail ? ` (${state.relayDetail.replace(/\.+$/, '')})` : '';
  if (state.relayState === 'idle') return 'Waiting for the relay app to report its status.';
  if (state.relayState === 'scanning') return 'The app is looking for the WU-BT10. Turn on the piano with the adapter plugged in, and close Casio Music Space on other devices.';
  if (state.relayState === 'connecting' || state.relayState === 'connected') return 'The app found the WU-BT10 and is subscribing to its MIDI; this takes a few seconds.';
  if (state.relayState === 'bluetooth-off') return `Bluetooth is off on the headset${detail}. Turn it on in Quest Settings; the app retries on its own.`;
  if (state.relayState === 'not-found') return `The app cannot find the WU-BT10${detail}. Power-cycle the adapter and piano and close Casio Music Space on other devices; the app keeps rescanning.`;
  if (state.relayState === 'stopped') return 'The relay app is stopped. Open "Kalymos MIDI relay" and tap "Start relay".';
  return `The relay app lost the WU-BT10${detail}. Keep the piano on and near the headset; the app reconnects on its own. If it repeats, power-cycle the adapter.`;
}

export function evaluateRelay(state) {
  const checks = [
    {
      label: 'Browser reaches the relay app (ws://127.0.0.1:8765)',
      ok: state.socket === 'open',
      pending: state.socket !== 'closed',
      fix: 'Install and open "Kalymos MIDI relay" on the Quest (it starts relaying on launch), then tap "Connect relay" here. If the app is running and this still fails, open its "Open monitor" page to check the relay outside this site.',
    },
    {
      label: 'Relay app subscribed to WU-BT10 MIDI',
      ok: state.relayState === 'streaming',
      pending: RELAY_PENDING.includes(state.relayState),
      fix: relayFix(state),
    },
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
