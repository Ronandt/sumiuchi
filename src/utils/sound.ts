//synthesized subtle Web Audio API keystroke sounds (zero external assets)

let audioCtx: AudioContext | null = null;
let master: GainNode | null = null;


const VOLUME_GAIN = { off: 0, normal: 1, loud: 2.2 } as const;
let volumeGain: number = VOLUME_GAIN.normal;

export function setSoundVolume(level: keyof typeof VOLUME_GAIN): void {
  volumeGain = VOLUME_GAIN[level];
  if (master) master.gain.value = volumeGain;
}


function getOutput(ctx: AudioContext): AudioNode {
  if (!master) {
    master = ctx.createGain();
    master.gain.value = volumeGain;
    master.connect(ctx.destination);
  }
  return master;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      audioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state !== 'running') {
    audioCtx.resume().catch(() => {});
    return null;
  }
  return audioCtx;
}

//clack clack clack
export function playKeyClick(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(320 + Math.random() * 45, now);
  osc.frequency.exponentialRampToValueAtTime(110, now + 0.028);

  gain.gain.setValueAtTime(0.055, now);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);

  osc.connect(gain);
  gain.connect(getOutput(ctx));
  osc.start(now);
  osc.stop(now + 0.035);


  const clickOsc = ctx.createOscillator();
  const clickGain = ctx.createGain();
  clickOsc.type = 'sine';
  clickOsc.frequency.setValueAtTime(1850 + Math.random() * 250, now);
  clickOsc.frequency.exponentialRampToValueAtTime(600, now + 0.01);

  clickGain.gain.setValueAtTime(0.022, now);
  clickGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.012);

  clickOsc.connect(clickGain);
  clickGain.connect(getOutput(ctx));
  clickOsc.start(now);
  clickOsc.stop(now + 0.015);
}

//thud
export function playMistype(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(145, now);
  osc.frequency.exponentialRampToValueAtTime(68, now + 0.075);

  gain.gain.setValueAtTime(0.09, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

  osc.connect(gain);
  gain.connect(getOutput(ctx));
  osc.start(now);
  osc.stop(now + 0.09);
}

//two note chime 
export function playSentenceComplete(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [587.33, 880.0]; //d5 -> a5

  notes.forEach((freq, i) => {
    const start = now + i * 0.055;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.048, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.22);

    osc.connect(gain);
    gain.connect(getOutput(ctx));
    osc.start(start);
    osc.stop(start + 0.24);
  });
}

//four note chime 
export function playSessionComplete(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5]; //c5 e5 g5 c6

  notes.forEach((freq, i) => {
    const start = now + i * 0.07;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.05, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.36);

    osc.connect(gain);
    gain.connect(getOutput(ctx));
    osc.start(start);
    osc.stop(start + 0.38);
  });
}
