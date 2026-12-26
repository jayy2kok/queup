/**
 * WebAudio chime synthesis + Vibration API helpers — no audio asset files required.
 *
 * Used by the TV board ("audio chime toggle") and the customer live ticket
 * ("audio, vibration, and web alerts"). Routes tones through a dynamics compressor
 * and layers a subtle triangle harmonic so small phone speakers project clearly
 * without digital clipping.
 */

let audioContext: AudioContext | null = null;
let compressorNode: DynamicsCompressorNode | null = null;

export const VIBRATE_TURN_CALLED: number[] = [300, 120, 300, 120, 500];
export const VIBRATE_APPROACHING: number[] = [180, 100, 180];
export const VIBRATE_SWAP_OFFER: number[] = [200, 100, 200];
export const VIBRATE_TEST: number[] = [140, 80, 140];

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  const ctx = audioContext ?? new Ctor();
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  audioContext = ctx;
  return ctx;
}

function getMasterDestination(ctx: AudioContext): AudioNode {
  if (compressorNode && compressorNode.context === ctx) {
    return compressorNode;
  }
  if (typeof ctx.createDynamicsCompressor !== 'function') {
    return ctx.destination;
  }
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-12, ctx.currentTime);
  compressor.knee.setValueAtTime(12, ctx.currentTime);
  compressor.ratio.setValueAtTime(6, ctx.currentTime);
  compressor.attack.setValueAtTime(0.003, ctx.currentTime);
  compressor.release.setValueAtTime(0.15, ctx.currentTime);
  compressor.connect(ctx.destination);
  compressorNode = compressor;
  return compressor;
}

function scheduleTone(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  startAt: number,
  duration: number,
  gain: number,
): void {
  const osc = ctx.createOscillator();
  const harmonic = ctx.createOscillator();
  const env = ctx.createGain();
  const harmonicEnv = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, startAt);

  // Subtle octave overtone makes alerts audible on tiny smartphone speakers.
  harmonic.type = 'triangle';
  harmonic.frequency.setValueAtTime(freq * 2, startAt);

  env.gain.setValueAtTime(0.0001, startAt);
  env.gain.linearRampToValueAtTime(gain, startAt + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  harmonicEnv.gain.setValueAtTime(0.0001, startAt);
  harmonicEnv.gain.linearRampToValueAtTime(gain * 0.32, startAt + 0.012);
  harmonicEnv.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  osc.connect(env);
  harmonic.connect(harmonicEnv);
  env.connect(dest);
  harmonicEnv.connect(dest);

  osc.start(startAt);
  osc.stop(startAt + duration);
  harmonic.start(startAt);
  harmonic.stop(startAt + duration);
}

interface ToneOptions {
  /** Frequency of the first (main) note in Hz. */
  startFreq?: number;
  /** Frequency of the second note in Hz. */
  endFreq?: number;
  /** Total duration in seconds. */
  duration?: number;
  /** Volume envelope peak, 0..1. */
  gain?: number;
}

/**
 * Unlock and resume the shared WebAudio context inside a user gesture so
 * later SSE-driven alerts are never blocked by mobile autoplay policies.
 */
export function unlockAudio(): void {
  const ctx = getContext();
  if (!ctx) {
    return;
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // Ignore if audio context is in a restricted state.
    }
  }
}

/** Play a single ascending two-note chime. */
export function playChime(options: ToneOptions = {}): void {
  const { startFreq = 660, endFreq = 880, duration = 0.38, gain = 0.72 } = options;
  const ctx = getContext();
  if (!ctx) {
    return;
  }

  const dest = getMasterDestination(ctx);
  const t0 = ctx.currentTime;
  scheduleTone(ctx, dest, startFreq, t0, duration, gain);
  scheduleTone(ctx, dest, endFreq, t0 + 0.16, duration, gain);
}

/**
 * Play an urgent double three-note chime when a token becomes CALLED/RECALLED.
 */
export function playYourTurnChime(): void {
  const ctx = getContext();
  if (!ctx) {
    return;
  }
  const dest = getMasterDestination(ctx);
  const t0 = ctx.currentTime;
  const notes = [740, 988, 1318];
  notes.forEach((freq, idx) => {
    scheduleTone(ctx, dest, freq, t0 + idx * 0.11, 0.34, 0.85);
    scheduleTone(ctx, dest, freq, t0 + 0.48 + idx * 0.11, 0.36, 0.85);
  });
}

/** Clear two-note chime when the customer enters the approaching-turn window. */
export function playApproachingChime(): void {
  playChime({ startFreq: 587, endFreq: 880, duration: 0.4, gain: 0.65 });
}

/** Calmer chime for completed/served transitions on the TV board. */
export function playServedChime(): void {
  playChime({ startFreq: 523, endFreq: 659, duration: 0.4, gain: 0.45 });
}

/** Distinct three-note ping announcing an incoming swap offer. */
export function playSwapOfferChime(): void {
  const ctx = getContext();
  if (!ctx) {
    return;
  }
  const dest = getMasterDestination(ctx);
  const t0 = ctx.currentTime;
  scheduleTone(ctx, dest, 523, t0, 0.3, 0.72);
  scheduleTone(ctx, dest, 784, t0 + 0.12, 0.3, 0.72);
  scheduleTone(ctx, dest, 659, t0 + 0.24, 0.34, 0.72);
}

/** Whether the browser exposes the Web Vibration API (supported on Android, absent on iOS). */
export function isVibrationSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/** Trigger a haptic vibration pattern if supported by the device/browser. */
export function vibratePattern(pattern: number | number[]): boolean {
  if (!isVibrationSupported()) {
    return false;
  }
  try {
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

/** Unlock audio and emit a crisp preview chime + vibration for user verification. */
export function playTestAlert(): void {
  unlockAudio();
  playYourTurnChime();
  vibratePattern(VIBRATE_TEST);
}
