import assert from 'node:assert/strict';
import test from 'node:test';
import { observeXRSession } from '../src/xr-session.js';

test('restores the preview on the Three sessionend event, not on the native end event', () => {
  const xr = Object.assign(new EventTarget(), { isPresenting: true });
  const session = new EventTarget();
  const calls = [];
  const watch = observeXRSession(xr, {
    restorePreview() {
      assert.equal(xr.isPresenting, false);
      calls.push('restore camera');
    },
    onEnd: () => calls.push('notify app'),
    onVisibility: () => {},
  });
  watch(session);
  session.dispatchEvent(new Event('end'));
  assert.deepEqual(calls, []);
  xr.isPresenting = false;
  xr.dispatchEvent(new Event('sessionend'));
  assert.deepEqual(calls, ['restore camera', 'notify app']);
});

test('tracks only XR visibility and detaches after end, failure, or replacement', () => {
  const xr = new EventTarget();
  const states = [];
  const watch = observeXRSession(xr, {
    restorePreview: () => {}, onEnd: () => {}, onVisibility: (paused) => states.push(paused),
  });
  const report = (session, value) => {
    session.visibilityState = value;
    session.dispatchEvent(new Event('visibilitychange'));
  };
  const first = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const second = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  watch(first);
  new EventTarget().dispatchEvent(new Event('visibilitychange'));
  report(first, 'visible-blurred');
  report(first, 'hidden');
  report(first, 'visible');
  const detach = watch(second);
  report(first, 'hidden');
  report(second, 'visible');
  detach();
  report(second, 'hidden');
  watch(first);
  xr.dispatchEvent(new Event('sessionend'));
  report(first, 'visible');
  assert.deepEqual(states, [false, true, true, false, true, false, true]);
});
