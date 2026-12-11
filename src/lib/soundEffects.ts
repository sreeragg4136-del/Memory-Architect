/**
 * Subtle, zero-dependency Web Audio API sound synthesizer for RecallForge.
 * Uses soft exponential envelopes and warm sine/triangle tones—never harsh or loud.
 */

let sharedAudioCtx: AudioContext | null = null;
let soundEffectsEnabled = true;

export function setSoundEffectsEnabled(enabled: boolean): void {
  soundEffectsEnabled = Boolean(enabled);
}

export function isSoundEffectsEnabled(): boolean {
  return soundEffectsEnabled;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }

  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {
      // Ignore autoplay resume blocks until user gesture
    });
  }

  return sharedAudioCtx;
}

function playSoftTone(params: {
  ctx: AudioContext;
  frequency: number;
  endFrequency?: number;
  startTime: number;
  duration: number;
  peakGain: number;
  type?: OscillatorType;
}): void {
  const {
    ctx,
    frequency,
    endFrequency,
    startTime,
    duration,
    peakGain,
    type = 'sine',
  } = params;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, startTime);
  if (endFrequency && endFrequency !== frequency) {
    osc.frequency.exponentialRampToValueAtTime(endFrequency, startTime + duration);
  }

  const attack = Math.min(0.014, duration * 0.25);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

/**
 * Ultra-subtle tactile tap/tick for tab switches and UI buttons.
 */
export function playTapSound(): void {
  if (!soundEffectsEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    playSoftTone({
      ctx,
      frequency: 540,
      endFrequency: 310,
      startTime: now,
      duration: 0.036,
      peakGain: 0.032,
      type: 'sine',
    });
  } catch {
    // Ignore audio context edge errors
  }
}

/**
 * Gentle, warm ascending two-note chime on recall completion.
 */
export function playRecallCompleteSound(): void {
  if (!soundEffectsEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    playSoftTone({
      ctx,
      frequency: 659.25, // E5
      startTime: now,
      duration: 0.16,
      peakGain: 0.048,
      type: 'sine',
    });
    playSoftTone({
      ctx,
      frequency: 987.77, // B5
      startTime: now + 0.075,
      duration: 0.24,
      peakGain: 0.052,
      type: 'triangle',
    });
  } catch {
    // Ignore audio context edge errors
  }
}

/**
 * Clean confirmation shimmer for XP Shop benefit purchases.
 */
export function playPurchaseSound(): void {
  if (!soundEffectsEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    playSoftTone({
      ctx,
      frequency: 783.99, // G5
      startTime: now,
      duration: 0.14,
      peakGain: 0.045,
      type: 'sine',
    });
    playSoftTone({
      ctx,
      frequency: 1046.5, // C6
      startTime: now + 0.065,
      duration: 0.22,
      peakGain: 0.05,
      type: 'triangle',
    });
  } catch {
    // Ignore audio context edge errors
  }
}

/**
 * Crisp, uplifting major-9th chord on milestone unlock celebrations.
 */
export function playMilestoneUnlockSound(forcePreview = false): void {
  if (!soundEffectsEnabled && !forcePreview) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1174.66]; // C5, E5, G5, D6
    notes.forEach((freq, index) => {
      playSoftTone({
        ctx,
        frequency: freq,
        startTime: now + index * 0.055,
        duration: index === notes.length - 1 ? 0.44 : 0.3,
        peakGain: index === notes.length - 1 ? 0.055 : 0.045,
        type: index % 2 === 0 ? 'sine' : 'triangle',
      });
    });
  } catch {
    // Ignore audio context edge errors
  }
}
