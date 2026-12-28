import { useCallback, useEffect, useRef } from 'react';
import { BreathPartName, BreathPattern } from '../services/breathPattern';

export type BreathSound = 'bell' | 'waves';

const BELLS: Record<BreathPartName, [hz: number, loudness: number]> = {
  'Breathe in': [528, 0.25],
  Hold: [440, 0.1],
  'Breathe out': [396, 0.25],
};
const WAVE_FADE_OUT_SHARE = 4 / 5.5; // Breathing in dies away slowly, so breathing out builds up just as slowly
export const REST_SECONDS = 2; // From the start of a chime to the new breath in
const QUICK_FADE_SECONDS = 0.3;
const SPEAK_AHEAD_SECONDS = 2; // Words are queued this far ahead

const addBell = (samples: Float32Array, rate: number, startSeconds: number, hz: number, loudness: number) => {
  const first = Math.round(startSeconds * rate);
  const count = Math.round(4 * rate);
  for (let i = 0; i < count; i++) {
    const t = i / rate;
    const attack = Math.min(1, t / 0.02);
    const fadeOut = Math.min(1, (count - i) / (0.2 * rate));
    const ring = Math.sin(2 * Math.PI * hz * t) * Math.exp(-1.3 * t)
      + 0.3 * Math.sin(2 * Math.PI * hz * 2.76 * t) * Math.exp(-4 * t);
    samples[(first + i) % samples.length] += loudness * attack * fadeOut * ring;
  }
};

/** A soft wave that dies away slowly, from this moment on. */
const makeWave = (count: number, rate: number): Float32Array => {
  const wave = new Float32Array(count);
  let once = 0;
  let twice = 0;
  for (let i = 0; i < count; i++) {
    const through = i / count;
    const cutoffHz = 250 + 900 * through;
    const mix = 1 - Math.exp((-2 * Math.PI * cutoffHz) / rate);
    once += mix * (Math.random() * 2 - 1 - once);
    twice += mix * (once - twice);
    const fade = through < 1 - WAVE_FADE_OUT_SHARE ? through / (1 - WAVE_FADE_OUT_SHARE) : (1 - through) / WAVE_FADE_OUT_SHARE;
    wave[i] = 1.1 * (0.5 - 0.5 * Math.cos(Math.PI * fade)) * twice; // Smooth, never abrupt
  }
  return wave;
};

/** Fills one whole breath of sound. Holds are quiet with waves, and a softer bell marks each one with bells. */
export const fillBreath = (samples: Float32Array, rate: number, sound: BreathSound, pattern: BreathPattern) => {
  for (const { name, start, seconds } of pattern.parts) {
    if (sound === 'bell') {
      const [hz, loudness] = BELLS[name];
      addBell(samples, rate, start, hz, loudness);
    } else if (name !== 'Hold') {
      // Breathing out is the same wave played backwards
      const wave = makeWave(Math.floor(seconds * rate), rate);
      samples.set(name === 'Breathe in' ? wave : wave.reverse(), Math.floor(start * rate));
    }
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
const VOICE_URLS: Record<BreathPartName, string> = {
  'Breathe in': new URL('../sounds/breathe-in.wav', import.meta.url).href,
  Hold: new URL('../sounds/hold.wav', import.meta.url).href,
  'Breathe out': new URL('../sounds/breathe-out.wav', import.meta.url).href,
};
type Voices = Record<BreathPartName, AudioBuffer>;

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
  nextPart: number; // Parts of breaths already dealt with
  wordsLeft: number;
}

interface Playing {
  context: AudioContext;
  breath: AudioBuffer;
  pattern: BreathPattern;
  everyBreath: boolean; // Say the words all the time, not only to begin
  voices: Voices | null; // null until loaded
  run: Run;
  speaker: number;
}

const startRun = (context: AudioContext, breath: AudioBuffer, pattern: BreathPattern, startsAt: number, everyBreath: boolean): Run => {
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
  return { source, volume, voice, echo, startsAt, nextPart: 0, wordsLeft: everyBreath ? Infinity : pattern.parts.length };
};

/** Queues the words that are nearly due, each as its sound begins. */
const speakDue = ({ context, voices, everyBreath, pattern, run }: Playing) => {
  if (!voices) return;
  const { parts } = pattern;
  while (run.wordsLeft > 0) {
    const part = parts[run.nextPart % parts.length];
    const at = run.startsAt + Math.floor(run.nextPart / parts.length) * pattern.seconds + part.start;
    if (at > context.currentTime + SPEAK_AHEAD_SECONDS) return;
    const isLate = at < context.currentTime - 0.05;
    const isTooSoon = !everyBreath && run.wordsLeft === parts.length && part.name !== 'Breathe in'; // Always "in" first
    if (!isLate && !isTooSoon) {
      speakSoftly(context, voices[part.name], at, run);
      run.wordsLeft--;
    }
    run.nextPart++;
  }
};

const loadVoices = async (context: AudioContext): Promise<Voices> => {
  const loaded = await Promise.all(Object.entries(VOICE_URLS).map(async ([name, url]) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return [name, await context.decodeAudioData(await response.arrayBuffer())];
  }));
  return Object.fromEntries(loaded);
};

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
    const { context, breath, pattern, everyBreath, run } = playing;
    const at = context.currentTime + 0.02;
    for (const { gain } of [run.volume, run.voice]) {
      gain.setValueAtTime(1, at);
      gain.linearRampToValueAtTime(0, at + QUICK_FADE_SECONDS);
    }
    if (startsAgain) {
      run.source.onended = () => run.voice.disconnect(); // Drops any word still queued
      run.source.stop(at + QUICK_FADE_SECONDS);
      playing.run = startRun(context, breath, pattern, at + REST_SECONDS, everyBreath);
    } else {
      for (const { gain } of [run.volume, run.voice]) {
        gain.setValueAtTime(0, at + REST_SECONDS);
        gain.linearRampToValueAtTime(1, at + REST_SECONDS + 1);
      }
      run.wordsLeft = everyBreath ? Infinity : pattern.parts.length;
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

  // Create the context in a tap: browsers only allow sound after one
  const start = useCallback((context: AudioContext, pattern: BreathPattern, sound: BreathSound, everyBreath: boolean, delaySeconds: number) => {
    stop();
    if (context.state !== 'running') context.resume().catch(e => console.error('Could not start the sound:', e));
    const breathingStartsAt = context.currentTime + delaySeconds;
    const rate = context.sampleRate;
    const breath = context.createBuffer(1, Math.round(rate * pattern.seconds), rate);
    fillBreath(breath.getChannelData(0), rate, sound, pattern);
    playCountIn(context, breathingStartsAt);
    const playing: Playing = {
      context,
      breath,
      pattern,
      everyBreath,
      voices: null,
      run: startRun(context, breath, pattern, breathingStartsAt, everyBreath),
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
