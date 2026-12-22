import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRelay, parseRelayMessage } from '../relay.js';

test('parses relay status and MIDI lines', () => {
  assert.deepEqual(parseRelayMessage('{"type":"status","state":"streaming","device":"WU-BT10 MIDI","detail":"Press a key"}'),
    { type: 'status', state: 'streaming', device: 'WU-BT10 MIDI', detail: 'Press a key' });
  assert.deepEqual(parseRelayMessage('{"type":"midi","data":[144,60,100],"time":5}'), { type: 'midi', data: [144, 60, 100], test: false });
  assert.deepEqual(parseRelayMessage('{"type":"midi","data":[128,60,0],"time":5,"test":true}'), { type: 'midi', data: [128, 60, 0], test: true });
});

test('rejects malformed relay lines', () => {
  assert.equal(parseRelayMessage('not json').type, 'invalid');
  assert.equal(parseRelayMessage('{"type":"midi","data":[]}').type, 'invalid');
  assert.equal(parseRelayMessage('{"type":"midi","data":[300]}').type, 'invalid');
  assert.equal(parseRelayMessage('null').type, 'invalid');
});

const base = { socket: 'idle', relayState: 'idle', relayDevice: '', relayDetail: '', noteOns: 0, noteOffs: 0 };

test('a refused WebSocket points at installing and starting the app', () => {
  const r = evaluateRelay({ ...base, socket: 'closed' });
  assert.equal(r.verdict, 'fail');
  assert.match(r.nextFix, /Kalymos MIDI relay/);
});

test('waits while the app scans, then for key presses, then passes', () => {
  const scanning = evaluateRelay({ ...base, socket: 'open', relayState: 'scanning' });
  assert.equal(scanning.verdict, 'waiting');
  assert.match(scanning.nextFix, /looking for the WU-BT10/);
  const streaming = evaluateRelay({ ...base, socket: 'open', relayState: 'streaming' });
  assert.equal(streaming.verdict, 'waiting');
  assert.match(streaming.nextFix, /Press any key/);
  assert.equal(evaluateRelay({ ...base, socket: 'open', relayState: 'streaming', noteOns: 1, noteOffs: 1 }).verdict, 'pass');
});

test('relay-side failures carry the app detail', () => {
  const r = evaluateRelay({ ...base, socket: 'open', relayState: 'not-found', relayDetail: 'No WU-BT10 found.' });
  assert.equal(r.verdict, 'fail');
  assert.match(r.nextFix, /cannot find the WU-BT10 \(No WU-BT10 found\)/);
  assert.match(evaluateRelay({ ...base, socket: 'open', relayState: 'disconnected', relayDetail: 'x' }).nextFix, /lost the WU-BT10/);
  assert.match(evaluateRelay({ ...base, socket: 'open', relayState: 'bluetooth-off' }).nextFix, /Bluetooth is off/);
});
