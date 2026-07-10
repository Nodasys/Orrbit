export function playTestSound(volume = 0.7, preset = "default"): void {
  const context = new AudioContext();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = preset === "soft" ? "sine" : "triangle";
  oscillator.frequency.value = preset === "urgent" ? 880 : 660;
  gain.gain.value = Math.max(0, Math.min(1, volume)) * 0.15;
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.18);
  oscillator.onended = () => void context.close();
}
