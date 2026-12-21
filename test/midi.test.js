import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, isCasio, noteName, parseMessage } from '../midi.js';

test('note names follow middle C = C4', () => {
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(21), 'A0');
  assert.equal(noteName(108), 'C8');
  assert.equal(noteName(61), 'C#4');
});

test('parses note-on, note-off and running-status note-off', () => {
  assert.deepEqual(parseMessage([0x90, 60, 100]), { type: 'note-on', channel: 1, note: 60, velocity: 100, name: 'C4' });
  assert.equal(parseMessage([0x80, 60, 64]).type, 'note-off');
  assert.equal(parseMessage([0x90, 60, 0]).type, 'note-off');
  assert.equal(parseMessage([0x93, 60, 1]).channel, 4);
});

test('parses sustain pedal and system messages', () => {
  assert.deepEqual(parseMessage([0xb0, 64, 127]), { type: 'control-change', channel: 1, controller: 64, value: 127, label: 'sustain' });
  assert.equal(parseMessage([0xfe]).type, 'active-sensing');
  assert.equal(parseMessage([0xf8]).type, 'clock');
});

test('recognises the Casio adapter by name or manufacturer', () => {
  assert.ok(isCasio({ name: 'WU-BT10 MIDI', manufacturer: '' }));
  assert.ok(isCasio({ name: 'Bluetooth MIDI', manufacturer: 'CASIO' }));
  assert.ok(isCasio({ name: 'PX-S1100' }));
  assert.ok(!isCasio({ name: 'Midi Through Port-0', manufacturer: 'Linux' }));
});

const base = { secureContext: true, apiAvailable: true, access: 'granted', accessError: null, inputs: [{}], noteOns: 0, noteOffs: 0 };

test('verdict fails at the first broken step', () => {
  const r = evaluate({ ...base, secureContext: false });
  assert.equal(r.verdict, 'fail');
  assert.equal(r.checks[0].status, 'fail');
  assert.ok(r.checks.slice(1).every((c) => c.status === 'waiting'));
  assert.match(r.nextFix, /HTTPS/);
});

test('missing API, denied access and no inputs each fail with a fix', () => {
  assert.match(evaluate({ ...base, apiAvailable: false }).nextFix, /Quest Browser/);
  assert.match(evaluate({ ...base, access: 'denied', accessError: 'NotAllowedError: x' }).nextFix, /Permission was blocked \(NotAllowedError: x\)/);
  assert.match(evaluate({ ...base, access: 'denied', accessError: 'InvalidStateError: init failed.' }).nextFix, /could not start its MIDI system \(InvalidStateError: init failed\)/);
  const noInputs = evaluate({ ...base, inputs: [] }).nextFix;
  assert.match(noInputs, /pair "WU-BT10 MIDI"/);
  assert.match(noInputs, /ignore "WU-BT10 AUDIO"/);
  assert.match(noInputs, /power-cycle/);
  assert.match(noInputs, /Only after it is paired, tap "Request MIDI access"/);
  assert.doesNotMatch(noInputs, /Do not pair/);
});

test('waits for user before access and before key presses', () => {
  assert.equal(evaluate({ ...base, access: 'idle' }).verdict, 'waiting');
  assert.equal(evaluate(base).verdict, 'waiting');
  assert.equal(evaluate({ ...base, noteOns: 1 }).verdict, 'waiting');
});

test('passes once note-on and note-off arrive', () => {
  assert.equal(evaluate({ ...base, noteOns: 1, noteOffs: 1 }).verdict, 'pass');
});
