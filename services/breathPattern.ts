export type PatternId = 'even' | 'box' | 'longOut' | '478';

interface PatternKind {
  id: PatternId;
  label: string;
  shares: [number, number, number, number]; // In, hold, out, hold, beside the seconds spent breathing in
  usual: number; // Seconds breathing in
  min: number;
  max: number;
}

export const PATTERNS: PatternKind[] = [
  { id: 'even', label: 'Even', shares: [1, 0, 1, 0], usual: 5.5, min: 4, max: 10 }, // Coherent breathing
  { id: 'box', label: 'Box', shares: [1, 1, 1, 1], usual: 4, min: 3, max: 8 },
  { id: 'longOut', label: 'Long out', shares: [1, 0, 1.5, 0], usual: 4, min: 3, max: 7 },
  { id: '478', label: '4-7-8', shares: [1, 1.75, 2, 0], usual: 4, min: 3, max: 6 },
];
export const PACE_STEP = 0.5;

export type BreathPartName = 'Breathe in' | 'Hold' | 'Breathe out';

export interface BreathPart {
  name: BreathPartName;
  start: number; // Seconds into the breath
  seconds: number;
}

/** One breath: in, sometimes a hold, out, and sometimes another hold. */
export interface BreathPattern {
  parts: BreathPart[];
  seconds: number;
  hasHold: boolean;
  title: string;
  detail: string;
}

const NAMES: BreathPartName[] = ['Breathe in', 'Hold', 'Breathe out', 'Hold'];
const SHORT_NAMES = { 'Breathe in': 'In', Hold: 'Hold', 'Breathe out': 'Out' };

export const buildPattern = (id: PatternId, pace: number): BreathPattern => {
  const { shares } = PATTERNS.find(p => p.id === id)!;
  const parts: BreathPart[] = [];
  let start = 0;
  shares.forEach((share, i) => {
    if (share === 0) return;
    const seconds = Math.round((share * pace) / PACE_STEP) * PACE_STEP;
    parts.push({ name: NAMES[i], start, seconds });
    start += seconds;
  });
  const isSame = parts.every(p => p.seconds === pace);
  return {
    parts,
    seconds: start,
    hasHold: parts.some(p => p.name === 'Hold'),
    title: isSame ? `${pace} seconds each` : `${pace} seconds in`,
    detail: parts.map(p => `${SHORT_NAMES[p.name]} ${p.seconds}`).join(' · '),
  };
};

export const partNamed = (pattern: BreathPattern, name: BreathPartName) => pattern.parts.find(p => p.name === name)!;

const round = (percent: number) => Number(percent.toFixed(3));

/** The circle grows, waits, shrinks and waits in time with the pattern, and each word shows during its part. */
export const patternStyles = ({ parts, seconds }: BreathPattern): string => {
  const percent = (time: number) => round((100 * time) / seconds);
  let size = 0.55;
  const circle = [`0% { transform: scale(${size}); }`];
  const words = parts.map((part, i) => {
    if (part.name === 'Breathe in') size = 1;
    if (part.name === 'Breathe out') size = 0.55;
    const from = percent(part.start);
    const to = percent(part.start + part.seconds);
    circle.push(`${to}% { transform: scale(${size}); }`);
    const frames = from === 0
      ? `0%, ${round(to - 2)}% { opacity: 1; } ${to}%, 98% { opacity: 0; } 100% { opacity: 1; }`
      : `0%, ${round(from - 2)}% { opacity: 0; } ${from}%, ${round(to - 2)}% { opacity: 1; } ${to}%, 100% { opacity: 0; }`;
    return `@keyframes breathe-word-${i} { ${frames} } .breathe-word-${i} { animation: breathe-word-${i} ${seconds}s linear infinite; }`;
  });
  return `@keyframes breathe-circle { ${circle.join(' ')} } .breathe-circle { animation: breathe-circle ${seconds}s ease-in-out infinite; } ${words.join(' ')}`;
};

const CIRCLE_SECONDS = 11; // The drift check was built around an 11 second breath, half in and half out

/**
 * Turns real seconds into the 11 second breath that the drift check knows, so it works at any pace.
 * Only for patterns without a hold.
 */
export class BreathClock {
  /** Real seconds for each second of the 11 second breath. */
  readonly stretch: number;
  private readonly inSeconds: number;
  private readonly outSeconds: number;
  private runs = [{ at: -Infinity, from: 0, circleFrom: 0 }];

  constructor(pattern: BreathPattern) {
    this.stretch = pattern.seconds / CIRCLE_SECONDS;
    this.inSeconds = partNamed(pattern, 'Breathe in').seconds;
    this.outSeconds = partNamed(pattern, 'Breathe out').seconds;
  }

  toCircle(time: number): number {
    const run = this.runs.filter(r => r.at <= time).pop()!;
    const into = time - run.from;
    if (into < 0) return run.circleFrom + into / this.stretch; // Resting before the new breath in
    const length = this.inSeconds + this.outSeconds;
    const breath = Math.floor(into / length);
    const at = into - breath * length;
    const half = CIRCLE_SECONDS / 2;
    const circleAt = at < this.inSeconds ? (at / this.inSeconds) * half : half + ((at - this.inSeconds) / this.outSeconds) * half;
    return run.circleFrom + breath * CIRCLE_SECONDS + circleAt;
  }

  /** A chime at one time, then a new breath in at a later time. */
  restart(at: number, from: number) {
    this.runs.push({ at, from, circleFrom: this.toCircle(at) + (from - at) / this.stretch });
  }
}
