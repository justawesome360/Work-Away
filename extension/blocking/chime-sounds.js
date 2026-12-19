import { DEFAULT_CHIME_VOLUME, MAX_CHIME_VOLUME } from "./alert-options.js";

const sounds = {
  glass: ["sine", [784, 1047, 1319], .13, .31],
  droplets: ["sine", [587, 880, 698], .15, .18],
  digital: ["triangle", [784, 784], .15, .11],
  wood: ["triangle", [349, 523, 440], .11, .09],
  sunrise: ["sine", [392, 494, 587, 784], .14, .26],
  sparkle: ["sine", [1047, 1568, 2093, 1568], .09, .21],
  chord: ["triangle", [392, 494, 587], .025, .50],
  chimes: ["sine", [880, 660, 1109], .21, .37],
  retro: ["square", [523, 659, 988], .13, .10],
  dusk: ["sine", [784, 659, 523], .19, .34],
};
let audio;

export async function playChimeSound(id, percent = DEFAULT_CHIME_VOLUME) {
  const level = Math.max(0, Math.min(MAX_CHIME_VOLUME, percent)) / 100;
  if (!level) return () => {};
  const [type, notes, spacing, length] = sounds[id] ?? sounds.glass;
  audio ??= new AudioContext();
  await audio.resume();
  const start = audio.currentTime + .015;
  const volume = audio.createGain();
  volume.gain.value = (type === "square" ? .045 : .11) * level;
  volume.connect(audio.destination);
  const oscillators = notes.map((frequency, i) => {
    const at = start + i * spacing;
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(.001, at);
    envelope.gain.exponentialRampToValueAtTime(1, at + .012);
    envelope.gain.exponentialRampToValueAtTime(.001, at + length);
    oscillator.connect(envelope).connect(volume);
    oscillator.start(at);
    oscillator.stop(at + length);
    return oscillator;
  });
  oscillators.at(-1).onended = () => volume.disconnect();
  return () => volume.disconnect();
}
