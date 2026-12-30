export type HapticFeedbackKind = 'tap' | 'verify' | 'batch_verify' | 'warning';

const HAPTIC_PATTERNS: Record<HapticFeedbackKind, number[]> = {
  tap: [10],
  verify: [14, 26, 20],
  batch_verify: [16, 26, 16, 26, 26],
  warning: [24],
};

export function getHapticPattern(kind: HapticFeedbackKind): number[] {
  return [...HAPTIC_PATTERNS[kind]];
}

export function canTriggerHaptic(
  lastTriggeredAt: number,
  now: number,
  cooldownMs = 700
): boolean {
  return now - lastTriggeredAt > cooldownMs;
}

/**
 * Triggers subtle, non-blocking tactile haptic feedback on devices supporting
 * the Vibration API while respecting prefers-reduced-motion.
 */
export function triggerHapticFeedback(kind: HapticFeedbackKind = 'verify'): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  if (typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      return false;
    }
    return navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    return false;
  }
}
