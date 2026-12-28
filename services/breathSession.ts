import type { Rise, SyncState, TiltSample } from './breathSync';

export interface Check {
  time: number;
  state: SyncState;
  rise: Rise | null;
}

export interface BreathSession {
  seconds: number; // As if every breath took 11 seconds, like every time in here
  stretch: number; // Real seconds for each of those
  line: number[]; // Rise and fall, POINTS_PER_SECOND a second. A usual breath runs from -1 to 1
  drifted: boolean[]; // For each point of the line
  shallowBreaths: number; // Breaths in well short of the usual depth
  resets: Reset[];
}

/** A chime stops the circle, which rests until it starts again from a breath in. */
export interface Reset {
  at: number; // The chime
  from: number; // The new breath in
}

export const POINTS_PER_SECOND = 5;
const BREATH_SECONDS = 11;
const CHECK_LAG_SECONDS = 5.5; // A check looks back over a whole breath, so it describes the middle of it
const SMOOTH_SECONDS = 5.5; // Half a breath, which levels out the extra rise that often finishes one
const SHALLOW_SHARE = 0.7;
const MIN_USUAL_DEGREES = 0.3;
const HIGHEST = 1.15; // Moving the phone by hand must not run off the graph

export const circleAt = (seconds: number, resets: Reset[] = []): number => {
  let start = 0;
  for (const reset of resets) {
    if (seconds < reset.at) break;
    if (seconds < reset.from) return -1; // Resting at its smallest
    start = reset.from;
  }
  return -Math.cos((2 * Math.PI * (seconds - start)) / BREATH_SECONDS);
};

const movingAverage = (values: number[], seconds: number): number[] => {
  const half = Math.round((seconds * POINTS_PER_SECOND) / 2);
  const sums = [0];
  values.forEach((v, i) => sums.push(sums[i] + v));
  return values.map((_, i) => {
    const from = Math.max(0, i - half);
    const to = Math.min(values.length, i + half + 1);
    return (sums[to] - sums[from]) / (to - from);
  });
};

/** The share of the graph not marked as drifted, up to a time and leaving out the rests after chimes. */
export const measureInTime = ({ drifted, resets, stretch }: BreathSession, until: number): { percent: number; seconds: number } | null => {
  const judged = drifted.filter((_, i) => {
    const time = i / POINTS_PER_SECOND;
    return time <= until && !resets.some(r => time >= r.at && time < r.from);
  });
  if (judged.length === 0) return null;
  return { percent: Math.round((100 * judged.filter(d => !d).length) / judged.length), seconds: (judged.length / POINTS_PER_SECOND) * stretch };
};

/** Counts breaths in that were cut short, beside this person's own usual depth. */
const countShallow = (tilt: number[], drifted: boolean[], resets: Reset[]): number => {
  const depths: number[] = [];
  const isMissing: boolean[] = [];
  // Each breath in, with a second to spare for following the sound a little late
  const length = Math.round((BREATH_SECONDS / 2 + 1) * POINTS_PER_SECOND);
  const starts: number[] = [];
  const isSettling: boolean[] = []; // The first breath after the start or a chime
  // Breaths are counted afresh after each chime
  [0, ...resets.map(r => r.from)].forEach((from, n) => {
    const end = n < resets.length ? Math.min(tilt.length, Math.round(resets[n].at * POINTS_PER_SECOND)) : tilt.length;
    const first = Math.round(from * POINTS_PER_SECOND);
    for (let start = first; start + length <= end; start += BREATH_SECONDS * POINTS_PER_SECOND) {
      starts.push(start);
      isSettling.push(start === first);
    }
  });
  for (const start of starts) {
    let lowest = Infinity;
    let depth = 0;
    for (let i = start; i < start + length; i++) {
      lowest = Math.min(lowest, tilt[i]);
      depth = Math.max(depth, tilt[i] - lowest);
    }
    depths.push(depth);
    // Already shown as drifted, so don't count it twice
    isMissing.push(drifted.slice(start, start + length).filter(Boolean).length > length / 2);
  }
  const usual = [...depths].sort((a, b) => a - b)[Math.floor(depths.length / 2)] ?? 0;
  if (depths.length < 3 || usual < MIN_USUAL_DEGREES) return 0;
  // A first breath is often still settling in
  return depths.filter((depth, i) => !isSettling[i] && !isMissing[i] && depth < SHALLOW_SHARE * usual).length;
};

/** The direction with the most movement, for a session that never kept time with the circle. */
const guessRise = (b: number[], g: number[], resets: Reset[]): Rise => {
  let bb = 0, gg = 0, bg = 0;
  b.forEach((v, i) => { bb += v * v; gg += g[i] * g[i]; bg += v * g[i]; });
  const angle = 0.5 * Math.atan2(2 * bg, bb - gg);
  const rise = { beta: Math.cos(angle), gamma: Math.sin(angle) };
  const match = b.reduce((sum, v, i) => sum + (v * rise.beta + g[i] * rise.gamma) * circleAt(i / POINTS_PER_SECOND, resets), 0);
  return match < 0 ? { beta: -rise.beta, gamma: -rise.gamma } : rise;
};

/** Turns the phone's tilt over a whole session into one line to draw. */
export const buildSession = (samples: TiltSample[], checks: Check[], resets: Reset[] = [], stretch = 1): BreathSession | null => {
  const learned = checks.filter(c => c.rise);
  if (samples.length < 2 || checks.length === 0) return null;

  const seconds = samples[samples.length - 1].time;
  const count = Math.floor(seconds * POINTS_PER_SECOND);
  const beta: number[] = [];
  const gamma: number[] = [];
  let next = 0;
  for (let i = 0; i < count; i++) {
    while (next < samples.length - 1 && samples[next + 1].time <= i / POINTS_PER_SECOND) next++;
    // Lying face down, beta jumps between 180 and -180, so undo the jump
    const last = i > 0 ? beta[i - 1] : samples[next].beta;
    beta.push(samples[next].beta - 360 * Math.round((samples[next].beta - last) / 360));
    gamma.push(samples[next].gamma);
  }

  // Remove slow slipping, quick jitter and small bumps, leaving the breathing
  const clean = (values: number[]) => {
    const smooth = movingAverage(values, SMOOTH_SECONDS);
    const drift = movingAverage(smooth, BREATH_SECONDS);
    return smooth.map((v, i) => v - drift[i]);
  };
  const b = clean(beta);
  const g = clean(gamma);

  const fallback = learned.length === 0 ? guessRise(b, g, resets) : null;
  const line: number[] = [];
  const drifted: boolean[] = [];
  let learnedAt = 0;
  let checkAt = 0;
  for (let i = 0; i < count; i++) {
    const time = i / POINTS_PER_SECOND;
    while (learnedAt < learned.length - 1 && learned[learnedAt].time < time) learnedAt++;
    // A check after a chime says nothing about the breathing before it
    const reset = resets.find(r => time < r.from);
    const isResting = reset !== undefined && time >= reset.at;
    const checkTime = Math.min(time + CHECK_LAG_SECONDS, reset?.at ?? Infinity);
    while (!isResting && checkAt < checks.length - 1 && checks[checkAt].time < checkTime) checkAt++;
    const rise = fallback ?? learned[learnedAt].rise!;
    line.push(b[i] * rise.beta + g[i] * rise.gamma);
    drifted.push(!isResting && checks[checkAt].state === 'outOfSync');
  }

  // Size the line by its breaths that kept time, or by all of it when none did
  const inTime = line.filter((_, i) => !drifted[i]);
  const sizes = (inTime.length > BREATH_SECONDS * POINTS_PER_SECOND ? inTime : line).map(Math.abs).sort((x, y) => x - y);
  // Lying still must look flat, not like magnified jitter
  const usual = Math.max(MIN_USUAL_DEGREES, sizes[Math.floor(sizes.length * 0.85)] ?? 0);
  return { seconds, stretch, line: line.map(v => Math.max(-HIGHEST, Math.min(HIGHEST, v / usual))), drifted, shallowBreaths: countShallow(line, drifted, resets), resets };
};
