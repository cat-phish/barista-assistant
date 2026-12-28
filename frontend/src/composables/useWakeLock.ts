// Keeps the screen on while brewing (docs/timer_architecture.md §3). The
// browser drops the lock when the app is hidden, so it's asked for again on return.
import { onMounted, onUnmounted } from 'vue';

export function useWakeLock() {
  let lock: WakeLockSentinel | null = null;
  let wanted = false;

  async function request(): Promise<void> {
    wanted = true;
    try {
      if ('wakeLock' in navigator) {
        const granted = await navigator.wakeLock.request('screen');
        if (wanted) {
          lock = granted;
          granted.addEventListener('release', () => {
            if (lock === granted) lock = null;
          });
        } else {
          await granted.release();
        }
      }
    } catch (err) {
      console.warn('Wake Lock request failed:', err);
    }
  }
  function hold(): void {
    if (!lock && !wanted) void request();
  }
  async function release(): Promise<void> {
    wanted = false;
    if (lock !== null) {
      const held = lock;
      lock = null;
      await held.release();
    }
  }
  function onVisibilityChange(): void {
    if (document.visibilityState === 'visible' && wanted && lock === null) void request();
  }

  onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange));
  onUnmounted(() => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    void release();
  });
  return { hold, release };
}
