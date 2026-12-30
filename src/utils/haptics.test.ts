import test from 'node:test';
import assert from 'node:assert/strict';
import { canTriggerHaptic, getHapticPattern, triggerHapticFeedback } from './haptics';

test('getHapticPattern returns distinct subtle tactile confirmation patterns', () => {
  assert.deepEqual(getHapticPattern('tap'), [10]);
  assert.deepEqual(getHapticPattern('verify'), [14, 26, 20]);
  assert.deepEqual(getHapticPattern('batch_verify'), [16, 26, 16, 26, 26]);
  assert.deepEqual(getHapticPattern('warning'), [24]);
});

test('canTriggerHaptic deduplicates rapid back-to-back verify feedback within cooldown', () => {
  assert.equal(canTriggerHaptic(0, 500), false);
  assert.equal(canTriggerHaptic(1000, 1700), false);
  assert.equal(canTriggerHaptic(1000, 1701), true);
  assert.equal(canTriggerHaptic(1000, 1301, 300), true);
});

test('triggerHapticFeedback safely returns false when running without browser Vibration API', () => {
  assert.equal(triggerHapticFeedback('verify'), false);
  assert.equal(triggerHapticFeedback('tap'), false);
});
