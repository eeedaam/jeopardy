export type SoundEffectType = 'right' | 'wrong' | 'timeout' | 'dd' | 'select' | 'final' | 'buzz' | 'buzzHost';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function playSound(type: SoundEffectType, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (
      freq: number,
      start: number,
      dur: number,
      wave: OscillatorType = 'sine',
      volume = 0.14
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(volume, now + start);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur);
    };

    switch (type) {
      case 'select':
        tone(587.33, 0, 0.08, 'triangle', 0.08);
        break;
      case 'right':
        tone(523.25, 0, 0.14, 'triangle', 0.16);
        tone(659.25, 0.08, 0.16, 'triangle', 0.16);
        tone(783.99, 0.16, 0.28, 'triangle', 0.14);
        break;
      case 'wrong':
        tone(175, 0, 0.26, 'sawtooth', 0.1);
        tone(130, 0.14, 0.28, 'sawtooth', 0.08);
        break;
      case 'timeout':
        tone(220, 0, 0.18, 'triangle', 0.16);
        tone(196, 0.18, 0.36, 'triangle', 0.16);
        break;
      case 'dd':
        tone(440, 0, 0.12, 'triangle', 0.16);
        tone(554.37, 0.1, 0.12, 'triangle', 0.16);
        tone(659.25, 0.2, 0.14, 'triangle', 0.16);
        tone(880, 0.32, 0.34, 'triangle', 0.14);
        break;
      case 'final':
        tone(392, 0, 0.22, 'triangle', 0.14);
        tone(523.25, 0.18, 0.22, 'triangle', 0.14);
        tone(659.25, 0.36, 0.42, 'triangle', 0.14);
        break;
      case 'buzz':
        // Crisp, punchy tactile game-show buzzer ding
        tone(660, 0, 0.1, 'triangle', 0.22);
        tone(990, 0.035, 0.22, 'sine', 0.18);
        break;
      case 'buzzHost':
        // Subtle chime for the host when the first player locks in
        tone(880, 0, 0.09, 'triangle', 0.12);
        tone(1174.66, 0.06, 0.16, 'sine', 0.1);
        break;
    }
  } catch {
    // Ignore browser audio autoplay errors
  }
}
