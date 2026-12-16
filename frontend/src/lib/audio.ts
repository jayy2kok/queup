/**
 * Tiny WebAudio chime synthesis — no audio asset files required.
 *
 * Used by the TV board ("audio chime toggle") and the customer live ticket
 * ("audio/web alerts"). Produces a short, pleasant two-tone ping that is
 * unmistakable but not shrill. All audio is user-gesture gated: browsers block
 * AudioContext creation/resume until a user interaction, so callers should
 * play the chime from an event handler (or after a user tap).
 */

let audioContext: AudioContext | null = null;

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

/** Play a single ascending two-note chime. */
export function playChime(options: ToneOptions = {}): void {
  const { startFreq = 660, endFreq = 880, duration = 0.35, gain = 0.18 } = options;
  const ctx = getContext();
  if (!ctx) {
    return;
  }

  const t0 = ctx.currentTime;

  // First tone: a clear mid note.
  const osc1 = ctx.createOscillator();
  const gain1 = ctx.createGain();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(startFreq, t0);
  gain1.gain.setValueAtTime(0, t0);
  gain1.gain.linearRampToValueAtTime(gain, t0 + 0.01);
  gain1.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc1.connect(gain1);
  gain1.connect(ctx.destination);
  osc1.start(t0);
  osc1.stop(t0 + duration);

  // Second tone: a soft fifth above, starting slightly later.
  const osc2 = ctx.createOscillator();
  const gain2 = ctx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(endFreq, t0 + 0.18);
  gain2.gain.setValueAtTime(0, t0 + 0.18);
  gain2.gain.linearRampToValueAtTime(gain, t0 + 0.19);
  gain2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18 + duration);
  osc2.connect(gain2);
  gain2.connect(ctx.destination);
  osc2.start(t0 + 0.18);
  osc2.stop(t0 + 0.18 + duration);
}

/**
 * Play a chime when a token becomes CALLED (customer "your turn" alert) or
 * SERVED on the TV board. Individual tunable notes let surfaces differentiate
 * "your turn" (higher/urgent) from "now served" (lower/calm).
 *
 * Exposed as a plain function so any surface (React or not) can call it.
 */
export function playYourTurnChime(): void {
  playChime({ startFreq: 740, endFreq: 988, duration: 0.4, gain: 0.2 });
}

/** Calmer chime for completed/served transitions on the TV board. */
export function playServedChime(): void {
  playChime({ startFreq: 523, endFreq: 659, duration: 0.4, gain: 0.15 });
}

/** Distinct two-tone ping announcing an incoming swap offer. */
export function playSwapOfferChime(): void {
  playChime({ startFreq: 494, endFreq: 659, duration: 0.32, gain: 0.16 });
}
