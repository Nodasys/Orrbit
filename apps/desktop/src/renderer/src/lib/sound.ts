/**
 * Notification sounds, played by Orrbit itself so they follow its volume and the sound chosen
 * for messages or for mentions. Windows is asked to stay silent, so nothing plays twice.
 */

export const SOUND_PRESETS = ["default", "soft", "bright", "urgent"] as const;
export type SoundPreset = (typeof SOUND_PRESETS)[number];

interface Note {
  /** Seconds after the start. */
  at: number;
  frequency: number;
  length: number;
  wave?: OscillatorType;
}

const NOTES: Record<SoundPreset, Note[]> = {
  // Two rising notes: a gentle "ding-dong" for ordinary messages.
  default: [
    { at: 0, frequency: 659.25, length: 0.22 },
    { at: 0.09, frequency: 880, length: 0.32 },
  ],
  // One low, round note.
  soft: [{ at: 0, frequency: 523.25, length: 0.42, wave: "sine" }],
  // A quick bright arpeggio: easy to tell apart, made for mentions.
  bright: [
    { at: 0, frequency: 1046.5, length: 0.16 },
    { at: 0.07, frequency: 1318.5, length: 0.16 },
    { at: 0.14, frequency: 1568, length: 0.3 },
  ],
  // Three short taps for things that should not be missed.
  urgent: [
    { at: 0, frequency: 880, length: 0.11, wave: "square" },
    { at: 0.14, frequency: 880, length: 0.11, wave: "square" },
    { at: 0.28, frequency: 1174.7, length: 0.18, wave: "square" },
  ],
};

/** Several notifications at once make one sound, not a burst. */
const MIN_GAP_MS = 450;

let context: AudioContext | null = null;
let lastPlayedAt = 0;

function audio(): AudioContext {
  if (!context || context.state === "closed") context = new AudioContext();
  return context;
}

export function isSoundPreset(value: unknown): value is SoundPreset {
  return typeof value === "string" && (SOUND_PRESETS as readonly string[]).includes(value);
}

export function playSound(preset: string, volume = 0.7, options: { force?: boolean } = {}): void {
  const now = Date.now();
  if (!options.force && now - lastPlayedAt < MIN_GAP_MS) return;
  const level = Math.max(0, Math.min(1, volume));
  if (level === 0) return;
  lastPlayedAt = now;

  try {
    const ctx = audio();
    if (ctx.state === "suspended") void ctx.resume();
    const start = ctx.currentTime + 0.02;
    // Ears hear loudness on a curve; squaring keeps the low end of the slider usable.
    const peak = level * level * 0.22;
    for (const note of NOTES[isSoundPreset(preset) ? preset : "default"]) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = note.wave ?? "triangle";
      oscillator.frequency.value = note.frequency;
      const begin = start + note.at;
      const end = begin + note.length;
      const notePeak = note.wave === "square" ? peak * 0.35 : peak;
      gain.gain.setValueAtTime(0.0001, begin);
      gain.gain.exponentialRampToValueAtTime(notePeak, begin + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(begin);
      oscillator.stop(end + 0.02);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    }
  } catch {
    // No audio device: a notification without sound is still a notification.
  }
}

export function playTestSound(volume = 0.7, preset = "default"): void {
  playSound(preset, volume, { force: true });
}
