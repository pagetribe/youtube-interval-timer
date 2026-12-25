import { useCallback, useEffect, useRef, useState } from 'react';
import { BreathSession, buildSession, Check, measureInTime, POINTS_PER_SECOND, Reset } from '../services/breathSession';
import { addToHistory, loadHistory } from '../services/breathHistory';
import { BreathSync, TiltSample } from '../services/breathSync';

const CHECK_MS = 250;
const CHECKS_BEFORE_CHIME = 4;
const GOOD_CHECK_WORTH = 0.15; // Small signs of drifting add up, and fade slowly while in time
const SECONDS_BETWEEN_CHIMES = 11; // From the start of one to the start of the next
const SENSOR_WAIT_SECONDS = 2;
const QUIET_SECONDS = 0.4; // Phones report nothing while perfectly still
const PICK_UP_SECONDS = 5; // Reaching for the phone at the end isn't breathing
const MIN_SAVED_SECONDS = 30; // Too short a session says nothing about improving

export interface BreathReport {
  inSyncPercent: number | null; // null when there was too little to judge
  chimes: number;
  session: BreathSession | null;
}

export type SensorState = 'waiting' | 'working' | 'blocked';

/**
 * While breathing, calls onDrift when the phone feels a stomach out of time with the circle.
 * onDrift starts the breathing again, and returns the seconds until the new breath in.
 * It returns null when it only chimed, because the session is nearly over.
 */
export const useBreathSync = () => {
  const [sensor, setSensor] = useState<SensorState>('waiting');
  const [report, setReport] = useState<BreathReport | null>(null);
  const [history, setHistory] = useState(loadHistory);
  const finishRef = useRef<((showReport: boolean) => void) | null>(null);

  const stop = useCallback(() => {
    finishRef.current?.(true);
    finishRef.current = null;
  }, []);

  const start = useCallback((delaySeconds: number, lastChimeAllowed: number, onDrift: () => number | null) => {
    finishRef.current?.(false);
    setReport(null);
    setSensor('waiting');

    const startedAt = performance.now() + delaySeconds * 1000; // When the circle starts moving
    const sync = new BreathSync();
    const samples: TiltSample[] = [];
    const checks: Check[] = [];
    let hasSensor = false;
    let chimes = 0;
    let lastChimeAt = -Infinity;
    let driftingChecks = 0;
    const resets: Reset[] = [];

    let latest: TiltSample | null = null;
    const addTilt = (sample: TiltSample) => {
      latest = sample;
      sync.add(sample);
      const last = samples[samples.length - 1];
      if (!last || sample.time - last.time >= 0.9 / POINTS_PER_SECOND) samples.push(sample);
    };

    const onTilt = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      if (!hasSensor) setSensor('working');
      hasSensor = true;
      const time = (performance.now() - startedAt) / 1000;
      if (time < 0) return;
      addTilt({ time, beta: event.beta, gamma: event.gamma });
    };

    const checker = window.setInterval(() => {
      const time = (performance.now() - startedAt) / 1000;
      if (!hasSensor && time > SENSOR_WAIT_SECONDS - delaySeconds) setSensor('blocked');
      if (!latest) return;
      if (time - latest.time > QUIET_SECONDS) addTilt({ ...latest, time }); // Still lying the same way
      if (time < (resets[resets.length - 1]?.from ?? 0)) return; // Resting after a chime, so nothing to judge
      const state = sync.check();
      checks.push({ time, state, rise: sync.rise });
      // A second of drifting in all, so an odd moment in a good breath doesn't chime
      driftingChecks = state === 'outOfSync' ? Math.min(CHECKS_BEFORE_CHIME, driftingChecks + 1) : Math.max(0, driftingChecks - GOOD_CHECK_WORTH);
      const isDrifting = state === 'outOfSync' && driftingChecks >= CHECKS_BEFORE_CHIME;
      if (isDrifting && time <= lastChimeAllowed && time - lastChimeAt >= SECONDS_BETWEEN_CHIMES) {
        lastChimeAt = time;
        chimes++;
        driftingChecks = 0;
        const rest = onDrift();
        if (rest === null) return;
        const from = time + rest;
        sync.restart(from);
        resets.push({ at: time, from });
      }
    }, CHECK_MS);

    let finished = false;
    finishRef.current = (showReport) => {
      finished = true;
      clearInterval(checker);
      window.removeEventListener('deviceorientation', onTilt);
      if (showReport && hasSensor) {
        const end = (performance.now() - startedAt) / 1000 - PICK_UP_SECONDS;
        const hasJudged = checks.some(c => c.time <= end && c.state !== 'learning');
        const session = buildSession(samples, checks, resets);
        const inTime = hasJudged && session ? measureInTime(session, end) : null;
        const inSyncPercent = inTime?.percent ?? null;
        setReport({ inSyncPercent, chimes, session });
        if (inTime && inTime.seconds >= MIN_SAVED_SECONDS) setHistory(addToHistory(inSyncPercent));
      }
    };

    const listen = () => {
      if (!finished) window.addEventListener('deviceorientation', onTilt);
    };
    // iPhones ask before sharing movement
    const requestPermission = (window as any).DeviceOrientationEvent?.requestPermission;
    if (requestPermission) requestPermission().then(listen).catch((e: unknown) => console.error('Movement not allowed:', e));
    else listen();
  }, []);

  useEffect(() => () => finishRef.current?.(false), []);

  const clearReport = useCallback(() => setReport(null), []);

  return { start, stop, clearReport, sensor, report, history };
};
