export function triggerHaptic(durationMs = 8): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    navigator.vibrate(durationMs);
  } catch {
    // Ignore vibration restrictions when user hasn't interacted yet
  }
}
