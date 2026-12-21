import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateBle, parseBlePacket } from '../ble.js';

test('parses a single timestamped note-on', () => {
  assert.deepEqual(parseBlePacket([0x80, 0x80, 0x90, 60, 100]), [[0x90, 60, 100]]);
});

test('parses running status with and without timestamps', () => {
  assert.deepEqual(parseBlePacket([0x80, 0x81, 0x90, 60, 100, 64, 90, 0x82, 67, 0]), [
    [0x90, 60, 100], [0x90, 64, 90], [0x90, 67, 0],
  ]);
});

test('parses several statuses and interleaved real-time bytes', () => {
  assert.deepEqual(parseBlePacket([0xa5, 0x80, 0x90, 60, 100, 0x81, 0xfe, 0x82, 0x80, 60, 64, 0x83, 0xb0, 64, 127, 0x84, 0xc0, 5]), [
    [0x90, 60, 100], [0xfe], [0x80, 60, 64], [0xb0, 64, 127], [0xc0, 5],
  ]);
});

test('collects sysex terminated by a timestamped F7', () => {
  assert.deepEqual(parseBlePacket([0x80, 0x80, 0xf0, 0x44, 0x01, 0x81, 0xf7]), [[0xf0, 0x44, 0x01, 0xf7]]);
});

test('ignores empty, malformed and truncated packets', () => {
  assert.deepEqual(parseBlePacket([]), []);
  assert.deepEqual(parseBlePacket([0x80]), []);
  assert.deepEqual(parseBlePacket([0x10, 0x80, 0x90, 60, 100]), []);
  assert.deepEqual(parseBlePacket([0x80, 0x80, 0x90, 60]), []);
});

const base = { secureContext: true, apiAvailable: true, radio: true, progress: 0, error: null, noteOns: 0, noteOffs: 0 };

test('missing Web Bluetooth fails with a fallback', () => {
  const r = evaluateBle({ ...base, apiAvailable: false });
  assert.equal(r.verdict, 'fail');
  assert.match(r.nextFix, /no Web Bluetooth/);
});

test('waits for the chooser, then for key presses', () => {
  assert.equal(evaluateBle(base).verdict, 'waiting');
  assert.match(evaluateBle(base).nextFix, /Connect WU-BT10/);
  const subscribed = evaluateBle({ ...base, progress: 4 });
  assert.equal(subscribed.verdict, 'waiting');
  assert.match(subscribed.nextFix, /Press any key/);
});

test('each connection stage failure names its own fix', () => {
  assert.match(evaluateBle({ ...base, error: { stage: 'device', message: 'NotFoundError: User cancelled.' } }).nextFix, /No device was chosen \(NotFoundError: User cancelled\)/);
  assert.match(evaluateBle({ ...base, progress: 1, error: { stage: 'gatt', message: 'NetworkError: x' } }).nextFix, /Close Casio Music Space/);
  assert.match(evaluateBle({ ...base, progress: 2, error: { stage: 'service', message: 'NotFoundError: x' } }).nextFix, /not "WU-BT10 AUDIO"/);
  assert.match(evaluateBle({ ...base, progress: 3, error: { stage: 'notify', message: 'NotSupportedError: x' } }).nextFix, /subscribe/);
  assert.equal(evaluateBle({ ...base, radio: false }).verdict, 'fail');
});

test('passes after subscribe, note-on and note-off', () => {
  assert.equal(evaluateBle({ ...base, progress: 4, noteOns: 1, noteOffs: 1 }).verdict, 'pass');
});
