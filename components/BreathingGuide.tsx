import React, { useEffect, useRef, useState } from 'react';
import { BreathSound, REST_SECONDS, useBreathSounds } from '../hooks/useBreathSounds';
import { useBreathSync } from '../hooks/useBreathSync';
import BreathResult from './BreathResult';
import BreathHistory from './BreathHistory';

const SOUNDS: { id: BreathSound; label: string }[] = [
  { id: 'bell', label: 'Bell' },
  { id: 'waves', label: 'Waves' },
];
const GET_READY_SECONDS = 5; // Matches .breathe-ready in src/index.css

type Mode = 'breathe' | 'track';

const BREATH_SECONDS = 11;
const LAST_CHIME_SECONDS = 3; // A chime needs this long to ring before the end
const breathsIn = (minutes: number) => Math.round((minutes * 60) / BREATH_SECONDS);
const MIN_MINUTES = 1;
const MAX_MINUTES = 60;
const DEFAULT_MINUTES = 6;

const SOUND_STORAGE_KEY = 'breathing-sound';
const MINUTES_STORAGE_KEY = 'breathing-minutes';
const VOICE_STORAGE_KEY = 'breathing-voice-every-breath';

const readSaved = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Storage can be turned off in the browser
  }
};

const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    console.error('Could not remember the choice:', e);
  }
};

const loadSound = (): BreathSound => {
  const saved = readSaved(SOUND_STORAGE_KEY);
  return SOUNDS.find(({ id }) => id === saved)?.id ?? 'waves';
};

const loadMinutes = (): number => {
  const saved = Number(readSaved(MINUTES_STORAGE_KEY));
  return Number.isInteger(saved) && saved >= MIN_MINUTES && saved <= MAX_MINUTES ? saved : DEFAULT_MINUTES;
};

/** Coherent breathing: 5.5 seconds in, 5.5 seconds out. The pace lives in src/index.css. */
const BreathingGuide: React.FC = () => {
  const [mode, setMode] = useState<Mode | null>(null);
  const [isReady, setIsReady] = useState(false); // True once the get-ready ring is full
  const isOn = mode !== null;
  const [sound, setSound] = useState<BreathSound>(loadSound);
  const [minutes, setMinutes] = useState(loadMinutes);
  const [isEveryBreath, setIsEveryBreath] = useState(() => readSaved(VOICE_STORAGE_KEY) === 'on');
  const [timing, setTiming] = useState({ startedAt: 0, breathingAt: 0 }); // When the latest breathing began
  const [isResting, setIsResting] = useState(false); // Between a chime and the new breath in
  const isBreathing = isOn && isReady && !isResting;
  const [isChoosing, setIsChoosing] = useState(false);
  const sounds = useBreathSounds();
  const { start: startSync, stop: stopSync, clearReport, sensor, report, history } = useBreathSync();

  const start = (newMode: Mode) => {
    sounds.start(sound, isEveryBreath, GET_READY_SECONDS);
    const now = performance.now();
    setTiming({ startedAt: now, breathingAt: now + GET_READY_SECONDS * 1000 });
    setIsResting(false);
    const length = breathsIn(minutes) * BREATH_SECONDS;
    if (newMode === 'track') startSync(GET_READY_SECONDS, length - LAST_CHIME_SECONDS, () => {
      // Only starts again if a whole breath still fits, so the session always ends
      const left = length - (performance.now() - now) / 1000 + GET_READY_SECONDS;
      const seconds = sounds.chime(left > BREATH_SECONDS + REST_SECONDS + 0.1);
      if (seconds === null) return null;
      setTiming(last => ({ ...last, breathingAt: performance.now() + seconds * 1000 }));
      setIsResting(true);
      return seconds;
    });
    else clearReport();
    setIsChoosing(false);
    setIsReady(false);
    setMode(newMode);
  };

  const stop = () => {
    sounds.stop();
    if (mode === 'track') stopSync();
    setMode(null);
  };

  useEffect(() => {
    if (!isOn) return;
    const timer = window.setTimeout(() => setIsReady(true), GET_READY_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [isOn]);

  useEffect(() => {
    if (!isResting) return;
    const timer = window.setTimeout(() => setIsResting(false), timing.breathingAt - performance.now());
    return () => clearTimeout(timer);
  }, [isResting, timing]);

  const stopRef = useRef(stop);
  useEffect(() => {
    stopRef.current = stop;
  });

  // The result sits below the circle, out of view on a phone
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (report) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [report]);

  // Finish by itself, at the end of a whole breath out
  useEffect(() => {
    if (!isOn) return;
    const planned = timing.startedAt + (GET_READY_SECONDS + breathsIn(minutes) * BREATH_SECONDS) * 1000;
    // Whole breaths from the latest start, as near the chosen time as they fit
    const left = Math.max(1, Math.round((planned - timing.breathingAt) / (BREATH_SECONDS * 1000)));
    const timer = window.setTimeout(() => {
      stopRef.current();
      navigator.vibrate?.([400, 200, 400, 200, 400]);
    }, timing.breathingAt + left * BREATH_SECONDS * 1000 - performance.now());
    return () => clearTimeout(timer);
  }, [isOn, minutes, timing]);

  const chooseSound = (id: BreathSound) => {
    stop();
    setSound(id);
    save(SOUND_STORAGE_KEY, id);
  };

  const changeVoice = (isWanted: boolean) => {
    setIsEveryBreath(isWanted);
    save(VOICE_STORAGE_KEY, isWanted ? 'on' : 'off');
  };

  const changeMinutes = (by: number) => {
    const next = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes + by));
    setMinutes(next);
    save(MINUTES_STORAGE_KEY, String(next));
  };

  // Nobody touches the phone while breathing, so stop the screen from going dark
  useEffect(() => {
    if (!isOn) return;
    let released = false;
    let lock: any = null;

    const keepScreenOn = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const newLock = await (navigator as any).wakeLock?.request('screen');
        if (released) newLock?.release();
        else lock = newLock;
      } catch (e) {
        console.error('Could not keep the screen on:', e);
      }
    };

    keepScreenOn();
    document.addEventListener('visibilitychange', keepScreenOn);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', keepScreenOn);
      lock?.release();
    };
  }, [isOn]);

  return (
    <section className="w-full max-w-4xl px-4 pb-10">
      <div className="relative mb-4 flex items-center justify-between">
        <h2 className="text-2xl font-bold">Breathing</h2>
        <button
          type="button"
          aria-expanded={isChoosing}
          onClick={() => setIsChoosing(!isChoosing)}
          disabled={isOn}
          className="flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-3 text-sm font-semibold text-gray-300 ring-1 ring-gray-800 disabled:opacity-30"
        >
          {SOUNDS.find(({ id }) => id === sound)?.label} · {minutes} min
          <svg viewBox="0 0 12 8" className={`h-2 w-3 ${isChoosing ? 'rotate-180' : ''}`} aria-hidden="true">
            <path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {isChoosing && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setIsChoosing(false)} />
            <div className="absolute right-0 top-full z-20 mt-2 w-full max-w-sm rounded-2xl bg-gray-900 p-3 shadow-2xl ring-1 ring-gray-700">
              <div className="flex gap-2">
                {SOUNDS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={sound === id}
                    onClick={() => chooseSound(id)}
                    className={`flex-1 rounded-xl px-3 py-3 font-semibold ring-1 ${sound === id ? 'bg-sky-500/30 ring-sky-400' : 'bg-gray-800 ring-gray-700'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between rounded-xl bg-gray-800 ring-1 ring-gray-700">
                <button type="button" aria-label="One minute less" onClick={() => changeMinutes(-1)} disabled={isOn || minutes === MIN_MINUTES} className="px-8 py-3 text-2xl font-semibold disabled:opacity-30">
                  −
                </button>
                <span className="font-semibold" aria-live="polite">{minutes} min</span>
                <button type="button" aria-label="One minute more" onClick={() => changeMinutes(1)} disabled={isOn || minutes === MAX_MINUTES} className="px-8 py-3 text-2xl font-semibold disabled:opacity-30">
                  +
                </button>
              </div>
              <label className="mt-3 flex items-center gap-3 rounded-xl bg-gray-800 px-4 py-4 font-semibold ring-1 ring-gray-700">
                <input
                  type="checkbox"
                  checked={isEveryBreath}
                  onChange={event => changeVoice(event.target.checked)}
                  className="h-5 w-5 flex-shrink-0 accent-sky-500"
                />
                <span className="[text-wrap:balance]">Voice says “in” and “out” on every breath</span>
              </label>
            </div>
          </>
        )}
      </div>
      <div className="flex w-full flex-col items-center gap-6 rounded-2xl bg-gray-900 p-4 ring-1 ring-gray-800">
        <div className="relative mt-2 flex h-56 w-56 items-center justify-center">
          <span className={`absolute inset-0 rounded-full bg-sky-500/30 ring-2 ring-sky-400 ${isBreathing ? 'breathe-circle' : 'scale-[0.55]'}`} />
          {!isOn && (
            <button
              type="button"
              onClick={() => start('track')}
              className="absolute inset-0 m-auto h-32 w-32 rounded-full text-xl font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-green-400"
            >
              Start
            </button>
          )}
          {isOn && !isReady && (
            <>
              <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden="true">
                <circle cx="50" cy="50" r="33" fill="none" strokeWidth="4" className="stroke-gray-700" />
                <circle cx="50" cy="50" r="33" fill="none" strokeWidth="4" strokeLinecap="round" pathLength="100" strokeDasharray="100" className="breathe-ready stroke-sky-400" />
              </svg>
              <span className="relative text-lg font-semibold">Get ready</span>
            </>
          )}
          {isOn && isReady && isResting && <span className="relative text-lg font-semibold">Get ready</span>}
          {isBreathing && (
            <>
              <span className="breathe-in absolute text-lg font-semibold">Breathe in</span>
              <span className="breathe-out absolute text-lg font-semibold">Breathe out</span>
            </>
          )}
        </div>
        {mode !== 'breathe' && (
          <p className="text-center text-sm text-gray-300">
            {mode === 'track' && sensor === 'blocked'
              ? 'This browser blocks movement, so it can’t chime when you drift.'
              : <>Lay the phone flat on your stomach.<br />It chimes if you drift.</>}
          </p>
        )}
        <button
          type="button"
          onClick={isOn ? stop : () => start('breathe')}
          className="w-full rounded-xl bg-gray-800 px-3 py-4 font-semibold ring-1 ring-gray-700 active:bg-gray-700"
        >
          {isOn ? 'Stop' : 'Just breathe, no chimes'}
        </button>
      </div>
      {report && !isOn && (
        <div ref={resultRef} className="mt-4 rounded-2xl bg-gray-900 p-4 ring-1 ring-gray-800">
          {report.inSyncPercent === null ? (
            <p className="font-semibold">That was too short to measure. Lie still with the phone for at least 20 seconds.</p>
          ) : (
            <>
              <p className="font-semibold">In time with the circle: {report.inSyncPercent}%</p>
              <p className="mt-1 text-sm text-gray-400">
                {report.chimes === 0 ? 'No chimes.' : `Chimed ${report.chimes} ${report.chimes === 1 ? 'time' : 'times'}.`}
              </p>
              {report.session !== null && report.session.shallowBreaths > 0 && (
                <p className="mt-1 text-sm text-gray-400">
                  {report.session.shallowBreaths} {report.session.shallowBreaths === 1 ? 'breath in was' : 'breaths in were'} much shallower than usual.
                </p>
              )}
              {report.session && <BreathResult session={report.session} />}
            </>
          )}
        </div>
      )}
      {!isOn && <BreathHistory history={history} />}
    </section>
  );
};

export default BreathingGuide;
