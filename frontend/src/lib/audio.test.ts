import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isVibrationSupported,
  playTestAlert,
  playYourTurnChime,
  unlockAudio,
  VIBRATE_TEST,
  VIBRATE_TURN_CALLED,
  vibratePattern,
} from './audio';

describe('audio & vibration helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('invokes navigator.vibrate safely when supported', () => {
    const vibrateMock = vi.fn(() => true);
    Object.defineProperty(window.navigator, 'vibrate', {
      configurable: true,
      value: vibrateMock,
    });

    expect(isVibrationSupported()).toBe(true);
    expect(vibratePattern(VIBRATE_TURN_CALLED)).toBe(true);
    expect(vibrateMock).toHaveBeenCalledWith(VIBRATE_TURN_CALLED);
  });

  it('synthesizes layered tones with DynamicsCompressorNode and triggers test alert', () => {
    const vibrateMock = vi.fn(() => true);
    Object.defineProperty(window.navigator, 'vibrate', {
      configurable: true,
      value: vibrateMock,
    });

    const mockGain = {
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    };
    const mockOsc = {
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const mockCompressor = {
      context: null as unknown,
      threshold: { setValueAtTime: vi.fn() },
      knee: { setValueAtTime: vi.fn() },
      ratio: { setValueAtTime: vi.fn() },
      attack: { setValueAtTime: vi.fn() },
      release: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
    };
    const mockCtx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => undefined),
      createDynamicsCompressor: vi.fn(() => {
        mockCompressor.context = mockCtx;
        return mockCompressor;
      }),
      createOscillator: vi.fn(() => ({ ...mockOsc })),
      createGain: vi.fn(() => ({ ...mockGain })),
      createBuffer: vi.fn(() => ({})),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
      })),
    };

    (window as unknown as { AudioContext?: unknown }).AudioContext = function AudioContextStub() {
      return mockCtx;
    };

    unlockAudio();
    playYourTurnChime();
    playTestAlert();

    expect(mockCtx.createDynamicsCompressor).toHaveBeenCalledTimes(1);
    expect(mockCtx.createOscillator).toHaveBeenCalled();
    expect(vibrateMock).toHaveBeenCalledWith(VIBRATE_TEST);
  });
});
