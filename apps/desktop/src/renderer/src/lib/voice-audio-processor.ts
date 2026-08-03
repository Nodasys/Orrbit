import type { AudioProcessorOptions, Track, TrackProcessor } from "livekit-client";

export interface VoiceAudioPolicy {
  inputVolume: number;
  voiceActivityDetection: boolean;
  automaticSensitivity: boolean;
  voiceActivitySensitivity: number;
  pushToTalk: boolean;
}

export class VoiceAudioProcessor
  implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions>
{
  readonly name = "orrbit-voice-gain-vad";
  processedTrack?: MediaStreamTrack;
  private policy: VoiceAudioPolicy;
  private source?: MediaStreamAudioSourceNode;
  private analyser?: AnalyserNode;
  private inputGain?: GainNode;
  private gate?: GainNode;
  private destination?: MediaStreamAudioDestinationNode;
  private timer: number | null = null;
  private noiseFloor = 0.015;
  private lastActiveAt = 0;

  constructor(policy: VoiceAudioPolicy) {
    this.policy = policy;
  }

  async init(options: AudioProcessorOptions): Promise<void> {
    const { audioContext, track } = options;
    this.source = audioContext.createMediaStreamSource(new MediaStream([track]));
    this.analyser = audioContext.createAnalyser();
    this.analyser.fftSize = 256;
    this.inputGain = audioContext.createGain();
    this.gate = audioContext.createGain();
    this.destination = audioContext.createMediaStreamDestination();
    this.source
      .connect(this.analyser)
      .connect(this.inputGain)
      .connect(this.gate)
      .connect(this.destination);
    this.processedTrack = this.destination.stream.getAudioTracks()[0];
    this.updatePolicy(this.policy);
    this.startVad();
  }

  async restart(options: AudioProcessorOptions): Promise<void> {
    await this.destroy();
    await this.init(options);
  }

  async destroy(): Promise<void> {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.source?.disconnect();
    this.analyser?.disconnect();
    this.inputGain?.disconnect();
    this.gate?.disconnect();
    this.processedTrack?.stop();
    this.processedTrack = undefined;
    this.source = undefined;
    this.analyser = undefined;
    this.inputGain = undefined;
    this.gate = undefined;
    this.destination = undefined;
  }

  updatePolicy(policy: VoiceAudioPolicy): void {
    this.policy = policy;
    if (this.inputGain) this.inputGain.gain.value = clamp(policy.inputVolume, 0, 1);
    if (this.gate && (!policy.voiceActivityDetection || policy.pushToTalk)) {
      this.gate.gain.value = 1;
    }
  }

  private startVad(): void {
    if (!this.analyser || !this.gate) return;
    const samples = new Float32Array(this.analyser.fftSize);
    this.timer = window.setInterval(() => {
      if (!this.analyser || !this.gate) return;
      if (!this.policy.voiceActivityDetection || this.policy.pushToTalk) {
        this.gate.gain.value = 1;
        return;
      }
      this.analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(
        samples.reduce((sum, value) => sum + value * value, 0) / samples.length,
      );
      const threshold = this.policy.automaticSensitivity
        ? Math.max(0.012, this.noiseFloor * 2.4)
        : manualVoiceThreshold(this.policy.voiceActivitySensitivity);
      if (rms < threshold) this.noiseFloor = this.noiseFloor * 0.96 + rms * 0.04;
      if (rms >= threshold) this.lastActiveAt = performance.now();
      this.gate.gain.value = voiceGateOpen(performance.now(), this.lastActiveAt) ? 1 : 0;
    }, 40);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function manualVoiceThreshold(sensitivity: number): number {
  return 0.01 + (1 - clamp(sensitivity, 0, 1)) * 0.16;
}

export function voiceGateOpen(now: number, lastActiveAt: number): boolean {
  return now - lastActiveAt < 220;
}
