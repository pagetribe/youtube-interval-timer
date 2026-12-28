import { useCallback, useEffect, useRef, useState } from 'react';
import { BreathSession, buildSession, Check, measureInTime, POINTS_PER_SECOND, Reset } from '../services/breathSession';
import { addToHistory, loadHistory } from '../services/breathHistory';
import { BreathClock, BreathPattern } from '../services/breathPattern';
import { BreathSync, TiltSample } from '../services/breathSync';

const CHECK_MS = 250;
const CHECKS_BEFORE_CHIME = 4;
const GOOD_CHECK_WORTH = 0.15; // Small signs of drifting add up, and fade slowly while in time
const MIN_SECONDS_BETWEEN_CHIMES = 11; // Or a whole breath, if longer. From the start of one to the start of the next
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

/** Some browsers ask before sharing movement. Call from a tap. Finishes once the question is answered. */
export const askForMovement = async (): Promise<void> => {
  try {
    await (window as any).DeviceOrientationEvent?.requestPermission?.();
  } catch (e) {
    console.error('Movement not allowed:', e);
  }
};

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

  const start = useCallback((pattern: BreathPattern, delaySeconds: number, lastChimeAllowed: number, onDrift: () => number | null) => {
    finishRef.current?.(false);
    setReport(null);
    setSensor('waiting');

    const startedAt = performance.now() + delaySeconds * 1000; // When the circle starts moving
    const sync = new BreathSync();
    const clock = new BreathClock(pattern); // Samples, checks and resets are kept in its time
    const secondsBetweenChimes = Math.max(MIN_SECONDS_BETWEEN_CHIMES, pattern.seconds);
    const samples: TiltSample[] = [];
    const checks: Check[] = [];
    let hasSensor = false;
    let chimes = 0;
    let lastChimeAt = -Infinity;
    let driftingChecks = 0;
    const resets: Reset[] = [];

    let restingUntil = 0;
    let latest: TiltSample | null = null; // In real time
    const addTilt = (real: TiltSample) => {
      latest = real;
      const sample = { ...real, time: clock.toCircle(real.time) };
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
      if (time < restingUntil) return; // Resting after a chime, so nothing to judge
      const state = sync.check();
      checks.push({ time: clock.toCircle(time), state, rise: sync.rise });
      // A second of drifting in all, so an odd moment in a good breath doesn't chime
      driftingChecks = state === 'outOfSync' ? Math.min(CHECKS_BEFORE_CHIME, driftingChecks + 1) : Math.max(0, driftingChecks - GOOD_CHECK_WORTH);
      const isDrifting = state === 'outOfSync' && driftingChecks >= CHECKS_BEFORE_CHIME;
      if (isDrifting && time <= lastChimeAllowed && time - lastChimeAt >= secondsBetweenChimes) {
        lastChimeAt = time;
        chimes++;
        driftingChecks = 0;
        const rest = onDrift();
        if (rest === null) return;
        restingUntil = time + rest;
        clock.restart(time, restingUntil);
        const from = clock.toCircle(restingUntil);
        sync.restart(from);
        resets.push({ at: clock.toCircle(time), from });
      }
    }, CHECK_MS);

    finishRef.current = (showReport) => {
      clearInterval(checker);
      window.removeEventListener('deviceorientation', onTilt);
      if (showReport && hasSensor) {
        const end = clock.toCircle((performance.now() - startedAt) / 1000 - PICK_UP_SECONDS);
        const hasJudged = checks.some(c => c.time <= end && c.state !== 'learning');
        const session = buildSession(samples, checks, resets, clock.stretch);
        const inTime = hasJudged && session ? measureInTime(session, end) : null;
        const inSyncPercent = inTime?.percent ?? null;
        setReport({ inSyncPercent, chimes, session });
        if (inTime && inTime.seconds >= MIN_SAVED_SECONDS) setHistory(addToHistory(inSyncPercent));
      }
    };

    window.addEventListener('deviceorientation', onTilt);
  }, []);

  useEffect(() => () => finishRef.current?.(false), []);

  const clearReport = useCallback(() => setReport(null), []);

  return { start, stop, clearReport, sensor, report, history };
};
