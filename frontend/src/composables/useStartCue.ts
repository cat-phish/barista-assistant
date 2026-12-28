// The beep and vibration when a countdown ends (docs/timer_architecture.md §3).
import { onUnmounted } from 'vue';

export function useStartCue() {
  let audio: AudioContext | null = null;

  // The context is only for the one beep, so it closes once that's played.
  function close(): void {
    if (audio && audio.state !== 'closed') void audio.close().catch(() => undefined);
    audio = null;
  }
  // Audio has to be unlocked in a tap, before the countdown that ends in a beep.
  function unlock(): void {
    close();
    try {
      audio = new AudioContext();
      void audio.resume().catch(() => undefined);
    } catch { /* Vibration is still available on supported devices. */ }
  }
  // A short beep and vibration where allowed; never blocks anything.
  function play(): void {
    try { navigator.vibrate?.(150); } catch { /* Optional device cue. */ }
    try {
      if (audio?.state === 'running') {
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        volume.gain.setValueAtTime(0.08, audio.currentTime);
        volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.15);
        tone.frequency.value = 880;
        tone.connect(volume).connect(audio.destination);
        tone.onended = close;
        tone.start();
        tone.stop(audio.currentTime + 0.15);
      } else close();
    } catch { close(); /* Audio support never blocks starting the brew. */ }
  }

  onUnmounted(close);
  return { unlock, play, close };
}
