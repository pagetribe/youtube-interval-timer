import { useCallback, useEffect, useRef } from 'react';

export type BreathSound = 'bell' | 'waves';

const HALF_BREATH_SECONDS = 5.5; // Matches the 11 second animation in src/index.css
const WAVE_FADE_OUT_SECONDS = 4; // Breathing in dies away slowly, so breathing out builds up just as slowly
export const REST_SECONDS = 2; // From the start of a chime to the new breath in
const QUICK_FADE_SECONDS = 0.3;
const SPEAK_AHEAD_SECONDS = 2; // Words are queued this far ahead

const addBell = (samples: Float32Array, rate: number, startSeconds: number, hz: number) => {
  const first = Math.round(startSeconds * rate);
  const count = Math.round(4 * rate);
  for (let i = 0; i < count; i++) {
    const t = i / rate;
    const attack = Math.min(1, t / 0.02);
    const fadeOut = Math.min(1, (count - i) / (0.2 * rate));
    const ring = Math.sin(2 * Math.PI * hz * t) * Math.exp(-1.3 * t)
      + 0.3 * Math.sin(2 * Math.PI * hz * 2.76 * t) * Math.exp(-4 * t);
    samples[first + i] += 0.25 * attack * fadeOut * ring;
  }
};

/** Breathing in is a soft wave. Breathing out is the very same wave played backwards. */
const addWaves = (samples: Float32Array, rate: number) => {
  const count = Math.floor(samples.length / 2);
  const fadeIn = HALF_BREATH_SECONDS - WAVE_FADE_OUT_SECONDS;
  let once = 0;
  let twice = 0;
  for (let i = 0; i < count; i++) {
    const t = i / rate;
    const cutoffHz = 250 + (900 * i) / count;
    const mix = 1 - Math.exp((-2 * Math.PI * cutoffHz) / rate);
    once += mix * (Math.random() * 2 - 1 - once);
    twice += mix * (once - twice);
    const fade = t < fadeIn ? t / fadeIn : (HALF_BREATH_SECONDS - t) / WAVE_FADE_OUT_SECONDS;
    const value = 1.1 * (0.5 - 0.5 * Math.cos(Math.PI * fade)) * twice; // Smooth, never abrupt
    samples[i] = value;
    samples[samples.length - 1 - i] = value;
  }
};

/** Fills one whole breath of sound: the "in" half, then the "out" half. */
export const fillBreath = (samples: Float32Array, rate: number, sound: BreathSound) => {
  if (sound === 'bell') {
    addBell(samples, rate, 0, 528);
    addBell(samples, rate, HALF_BREATH_SECONDS, 396);
  } else {
    addWaves(samples, rate);
  }
};

/** Three soft beeps, one a second, to say that breathing is about to start. */
const playCountIn = (context: AudioContext, breathingStartsAt: number) => {
  for (const secondsBefore of [3, 2, 1]) {
    const at = breathingStartsAt - secondsBefore;
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    oscillator.frequency.value = 440;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.1, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
    oscillator.connect(volume).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.3);
  }
};

const VOICE_VOLUME = 0.12; // Barely above the waves: people are meditating
const VOICE_URLS = [
  new URL('../sounds/breathe-in.wav', import.meta.url).href,
  new URL('../sounds/breathe-out.wav', import.meta.url).href,
];

/** A fading echo, as in a quiet room, so words melt away instead of stopping. */
const createEcho = (context: AudioContext): ConvolverNode => {
  const seconds = 1.8;
  const buffer = context.createBuffer(1, Math.round(seconds * context.sampleRate), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 3;
  const echo = context.createConvolver();
  echo.buffer = buffer;
  return echo;
};

const speakSoftly = (context: AudioContext, voice: AudioBuffer, at: number, run: Run) => {
  const source = context.createBufferSource();
  source.buffer = voice;
  source.playbackRate.value = 0.92; // A little slower and lower, which is calmer
  const muffle = context.createBiquadFilter(); // Takes the edge off
  muffle.type = 'lowpass';
  muffle.frequency.value = 2200;
  const volume = context.createGain();
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(VOICE_VOLUME, at + 0.3);
  source.connect(muffle).connect(volume);
  volume.connect(run.voice);
  volume.connect(run.echo);
  source.start(at);
};

/** Breathing from one breath in until the next chime. A chime ends it and a new one begins. */
interface Run {
  source: AudioBufferSourceNode;
  volume: GainNode; // Of the bell or waves that lead the breathing
  voice: GainNode; // Of the words and their echo
  echo: ConvolverNode;
  startsAt: number;
  nextHalf: number; // Half breaths already dealt with
  wordsLeft: number;
}

interface Playing {
  context: AudioContext;
  breath: AudioBuffer;
  everyBreath: boolean; // Say "in" and "out" all the time, not only to begin
  voices: AudioBuffer[] | null; // null until loaded
  run: Run;
  speaker: number;
}

const startRun = (context: AudioContext, breath: AudioBuffer, startsAt: number, everyBreath: boolean): Run => {
  const source = context.createBufferSource();
  source.buffer = breath;
  source.loop = true;
  const volume = context.createGain();
  source.connect(volume).connect(context.destination);
  source.start(startsAt);
  const voice = context.createGain();
  voice.connect(context.destination);
  const echo = createEcho(context);
  echo.connect(voice);
  return { source, volume, voice, echo, startsAt, nextHalf: 0, wordsLeft: everyBreath ? Infinity : 2 };
};

/** Queues the words that are nearly due, each as its sound begins. */
const speakDue = ({ context, voices, everyBreath, run }: Playing) => {
  if (!voices) return;
  while (run.wordsLeft > 0) {
    const at = run.startsAt + run.nextHalf * HALF_BREATH_SECONDS;
    if (at > context.currentTime + SPEAK_AHEAD_SECONDS) return;
    const isLate = at < context.currentTime - 0.05;
    const isOutFirst = !everyBreath && run.wordsLeft === 2 && run.nextHalf % 2 === 1; // Always "in" before "out"
    if (!isLate && !isOutFirst) {
      speakSoftly(context, voices[run.nextHalf % 2], at, run);
      run.wordsLeft--;
    }
    run.nextHalf++;
  }
};

const loadVoices = (context: AudioContext): Promise<AudioBuffer[]> =>
  Promise.all(VOICE_URLS.map(async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return context.decodeAudioData(await response.arrayBuffer());
  }));

export const useBreathSounds = () => {
  const playingRef = useRef<Playing | null>(null);

  const stop = useCallback(() => {
    if (!playingRef.current) return;
    clearInterval(playingRef.current.speaker);
    playingRef.current.context.close();
    playingRef.current = null;
  }, []);

  /**
   * One soft, low bell for a drift. A buzz can't be felt on the stomach.
   * The breathing starts again after a short rest. Returns the seconds until then,
   * or null when asked to carry on without starting again.
   */
  const chime = useCallback((startsAgain: boolean): number | null => {
    const playing = playingRef.current;
    if (!playing) return startsAgain ? REST_SECONDS : null;
    const { context, breath, everyBreath, run } = playing;
    const at = context.currentTime + 0.02;
    for (const { gain } of [run.volume, run.voice]) {
      gain.setValueAtTime(1, at);
      gain.linearRampToValueAtTime(0, at + QUICK_FADE_SECONDS);
    }
    if (startsAgain) {
      run.source.onended = () => run.voice.disconnect(); // Drops any word still queued
      run.source.stop(at + QUICK_FADE_SECONDS);
      playing.run = startRun(context, breath, at + REST_SECONDS, everyBreath);
    } else {
      for (const { gain } of [run.volume, run.voice]) {
        gain.setValueAtTime(0, at + REST_SECONDS);
        gain.linearRampToValueAtTime(1, at + REST_SECONDS + 1);
      }
      run.wordsLeft = everyBreath ? Infinity : 2;
    }
    // Lower than the bells that lead the breathing. The higher parts are what a phone's small speaker plays best
    for (const [hz, loudness, seconds] of [[330, 0.08, 4.5], [330 * 2.76, 0.03, 2.5], [330 * 5.4, 0.006, 0.8]]) {
      const oscillator = context.createOscillator();
      const volume = context.createGain();
      oscillator.frequency.value = hz;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(loudness, at + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      oscillator.connect(volume).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + seconds);
    }
    return startsAgain ? at + REST_SECONDS - context.currentTime : null;
  }, []);

  // Call from a tap: browsers only allow sound after one
  const start = useCallback((sound: BreathSound, everyBreath: boolean, delaySeconds: number) => {
    stop();
    const context = new AudioContext();
    const breathingStartsAt = context.currentTime + delaySeconds;
    const rate = context.sampleRate;
    const breath = context.createBuffer(1, Math.round(rate * HALF_BREATH_SECONDS * 2), rate);
    fillBreath(breath.getChannelData(0), rate, sound);
    playCountIn(context, breathingStartsAt);
    const playing: Playing = {
      context,
      breath,
      everyBreath,
      voices: null,
      run: startRun(context, breath, breathingStartsAt, everyBreath),
      speaker: window.setInterval(() => speakDue(playing), 500),
    };
    playingRef.current = playing;
    loadVoices(context)
      .then(voices => {
        if (playingRef.current !== playing) return; // Stopped while loading
        playing.voices = voices;
        speakDue(playing);
      })
      .catch(e => {
        if (playingRef.current === playing) console.error('Could not play the voice:', e);
      });
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { start, stop, chime };
};
