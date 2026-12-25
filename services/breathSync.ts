export interface TiltSample {
  time: number; // seconds since the breathing circle first started
  beta: number; // degrees
  gamma: number; // degrees
}

/** Direction the phone tilts when breathing in. */
export interface Rise {
  beta: number;
  gamma: number;
}

export type SyncState = 'learning' | 'inSync' | 'outOfSync';

/** What the latest answer was based on. */
export interface CheckDetails {
  rule: string;
  into: number; // Seconds since the last start
  usualLag: number; // Radians
  usualSwing: number; // Degrees
  lateness?: number; // Radians beyond the usual lag
  swing?: number; // Degrees
  steadiness?: number;
  unusual?: number; // Times the normal difference between breaths
}

const BREATH_SECONDS = 11;
const LEARN_SECONDS = 11; // One breath before judging anything
const GIVE_UP_LEARNING_SECONDS = 16; // The first breath is often still settling, so allow half of another
const NO_BREATHING_SECONDS = 7; // Before learning. Some people pause for 4 seconds at the top of a breath
const MIN_BREATHING_DEGREES = 0.3; // Less than this is no breathing
const MOVED_DEGREES = 25; // Lying this differently after a knock, the phone must learn again which way is up
const HANDLING_DEGREES = 15; // A tilt this big within half a second is a hand. A deep, quick breath reaches 9
const MIN_TILT_DEGREES = 0.15;
const MIN_LEARN_STEADINESS = 0.6; // Share of the movement that keeps the circle's pace
const MAX_LEARN_LATE = Math.PI / 4; // About 1.4 seconds
const MAX_LEARN_EARLY = Math.PI * 0.42; // Quick breathers reach the top long before the circle
const FADE_SECONDS = 8; // How fast older seconds stop counting
const STALL_SECONDS = 5.5; // Holding the breath
const STALL_SHARE = 0.15; // Of the usual movement
const MOVING_ABOUT = 3; // Times the usual movement
const MOVING_ABOUT_SECONDS = 4;
const FIRST_CHECK_SECONDS = 4; // After a start, once this person's breath is known
const WRONG_WAY_BREATHS = 3; // Before deciding the first breath misled us about which way is up
// The circle's breath is 11 seconds: in until 5.5, then out. These are moments in it, and shares of the usual swing
const BREATH_IN_SHOWS = 4; // By now, breathing in must show
const BREATH_IN_SHARE = 0.22;
const EARLY_OUT_FROM = 2;
const EARLY_OUT_SHARE = 0.25;
const EARLY_IN_FROM = 6;
const EARLY_IN_UNTIL = 8.5; // Later, many people's stomachs rise as they push out the last air
const EARLY_IN_SHARE = 0.2;
const BREATH_OUT_SHOWS = 8.75;
const STILL_UP_FROM = 1; // That last push is over by now, so a stomach still up has breathed in too soon
const STILL_UP_UNTIL = 1.75;
const STILL_UP_SHARE = 0.6;
const TIMING_FROM_SECONDS = 8; // Enough breathing to judge its timing as a whole
const MAX_LATE = 1.2; // About 2.1 seconds. Breaths in time reach 1.8
const MAX_EARLY = 1.3; // About 2.3 seconds. Breaths in time reach 2.1
const MIN_TIMING_SWING = 0.5; // Of the usual swing
const MIN_TIMING_STEADINESS = 0.4;
const UNEVEN = 0.1; // Steadiness of movement that isn't breathing in and out
const END_OF_BREATH_SECONDS = 8;
const PARTS = 22; // Half seconds in a breath
const USUAL_BREATHS = 4; // Before judging against the usual breath
const USUAL_AFTER_SECONDS = 6; // Old enough that a drift would have been noticed, so safe to learn from
const NEWEST_SHARE = 0.15; // How much each new breath counts in the usual one
const UNUSUAL_SECONDS = 2;
const MAX_UNUSUAL = 3.5; // Times the normal difference between this person's breaths
const LEAST_DIFFERENCE = 0.12; // Of the usual swing, so very even breathers aren't judged too strictly
const DEPTH_SHARE = 0.2; // How much each new breath counts in the usual swing

/**
 * How strongly, and how early or late, the phone tilts at the circle's pace over a whole breath.
 * Stomachs aren't smooth: many rise a second time to finish a breath. So this also fits a movement
 * at twice the pace, which takes up that extra rise and leaves the breath itself.
 * The latest seconds count most, so a drift shows sooner.
 */
const fitPace = (samples: TiltSample[]) => {
  const latest = samples[samples.length - 1].time;
  const weights = samples.map(s => Math.exp((s.time - latest) / FADE_SECONDS));
  const total = weights.reduce((a, b) => a + b, 0);
  const pace = (2 * Math.PI) / BREATH_SECONDS;
  // The circle is smallest at time 0, so its rise and fall is -cos
  const rows = samples.map(({ time }) => [
    -Math.cos(pace * time), -Math.sin(pace * time), Math.cos(2 * pace * time), Math.sin(2 * pace * time), 1,
  ]);
  const size = 5;

  // Least squares, solved by elimination. The last two columns are beta and gamma
  const table = Array.from({ length: size }, (_, i) => {
    const line = new Array(size + 2).fill(0);
    rows.forEach((row, n) => {
      for (let j = 0; j < size; j++) line[j] += weights[n] * row[i] * row[j];
      line[size] += weights[n] * row[i] * samples[n].beta;
      line[size + 1] += weights[n] * row[i] * samples[n].gamma;
    });
    line[i] += 1e-6 * total; // Never divide by zero
    return line;
  });
  for (let i = 0; i < size; i++) {
    const pivot = table[i][i];
    table[i] = table[i].map(v => v / pivot);
    for (let k = 0; k < size; k++) {
      if (k === i) continue;
      const share = table[k][i];
      table[k] = table[k].map((v, j) => v - share * table[i][j]);
    }
  }
  const beta = table.map(line => line[size]);
  const gamma = table.map(line => line[size + 1]);

  const mean = (values: number[]) => values.reduce((sum, v, n) => sum + weights[n] * v, 0) / total;
  const middle = { beta: mean(samples.map(s => s.beta)), gamma: mean(samples.map(s => s.gamma)) };
  const apply = (row: number[], amounts: number[]) => row.reduce((sum, v, i) => sum + v * amounts[i], 0);
  let power = 0;
  let unexplained = 0;
  samples.forEach((s, n) => {
    power += weights[n] * ((s.beta - middle.beta) ** 2 + (s.gamma - middle.gamma) ** 2);
    unexplained += weights[n] * ((s.beta - apply(rows[n], beta)) ** 2 + (s.gamma - apply(rows[n], gamma)) ** 2);
  });
  return { bCos: beta[0], bSin: beta[1], gCos: gamma[0], gSin: gamma[1], steadiness: 1 - unexplained / (power || 1) };
};

/** The usual height at each half second of a breath, and how much it differs from breath to breath. */
const emptyBreath = () => Array.from({ length: PARTS }, () => ({ height: 0, spread: 0, breaths: 0 }));

const wrap = (value: number, size: number) => ((value % size) + size) % size;

/** Follows the phone's tilt and says whether the breathing keeps time with the circle. */
export class BreathSync {
  private samples: TiltSample[] = [];
  private stillSince: number | null = null;
  private restingBefore: { beta: number; gamma: number } | null = null; // How it lay before a knock
  private usualLag = 0; // Radians behind the circle. Following a sound, everyone is a little late
  private usualSwing = 0; // Degrees from breathed out to breathed in
  private startsAt = 0; // When the first breath in since the last start began
  private oppositeBreaths = 0; // In a row
  private oppositeBreath = -1; // The latest one, counted from the last start
  private breathFailed = -1; // The latest breath that was out of time
  private breathDone = -1; // The latest breath whose depth was learned
  private lowBefore = Infinity; // Lowest in the breath before the last start
  private lastBeta: number | null = null;
  private usualBreath = emptyBreath();
  private usualLearnedTo = -Infinity;
  private middle: number | null = null; // Halfway between breathed out and breathed in
  private movingSince: number | null = null; // Moving about more than any breath
  rise: Rise | null = null; // Unknown until learned
  lastCheck: Readonly<CheckDetails> | null = null;

  /** A new breath in begins at this time. Keeps what it knows about the person. */
  restart(newStart: number) {
    this.startsAt = newStart;
    if (this.rise && this.samples.length > 0) {
      this.restingBefore ??= this.average();
      this.lowBefore = Infinity;
      const last = this.samples[this.samples.length - 1].time;
      for (let t = this.samples[0].time; t <= last; t += 0.25) this.lowBefore = Math.min(this.lowBefore, this.heightAt(t) ?? Infinity);
    }
    this.samples = [];
    this.stillSince = null;
    this.movingSince = null;
    this.breathFailed = -1;
    this.oppositeBreath = -1;
    this.breathDone = -1;
    this.usualLearnedTo = -Infinity;
    this.middle = null;
  }

  add(sample: TiltSample) {
    sample = { ...sample, time: sample.time - this.startsAt }; // From here on, 0 is the start of a breath in
    if (sample.time < 0) return; // Resting before a new start
    const last = this.samples[this.samples.length - 1];
    if (last && sample.time - last.time < 0.05) return; // 20 a second is plenty
    // Lying face down, beta jumps between 180 and -180, so undo the jump
    if (this.lastBeta !== null) sample = { ...sample, beta: sample.beta - 360 * Math.round((sample.beta - this.lastBeta) / 360) };
    this.lastBeta = sample.beta;
    this.samples.push(sample);
    while (this.samples[0].time < sample.time - LEARN_SECONDS) this.samples.shift();

    let i = this.samples.length - 1;
    while (i > 0 && this.samples[i].time > sample.time - 0.5) i--;
    const before = this.samples[i];
    const moved = Math.hypot(sample.beta - before.beta, sample.gamma - before.gamma);
    if (this.stillSince === null || moved > HANDLING_DEGREES) {
      // Knocked, picked up or put down
      if (this.rise && !this.restingBefore) this.restingBefore = this.average();
      this.stillSince = sample.time;
      this.samples = [sample];
      this.usualLearnedTo = -Infinity;
      this.middle = null;
    } else if (this.restingBefore && sample.time - this.stillSince > 3) {
      const now = this.average();
      if (Math.hypot(now.beta - this.restingBefore.beta, now.gamma - this.restingBefore.gamma) > MOVED_DEGREES) {
        this.rise = null;
        this.lowBefore = Infinity;
        this.usualBreath = emptyBreath();
      }
      this.restingBefore = null;
    }
  }

  check(): SyncState {
    const into = this.samples[this.samples.length - 1]?.time ?? 0;
    const details: CheckDetails = { rule: 'too early to say', into, usualLag: this.usualLag, usualSwing: this.usualSwing };
    this.lastCheck = details;
    return this.judge(details);
  }

  private judge(details: CheckDetails): SyncState {
    const now = details.into;
    const still = this.stillSince === null ? 0 : now - this.stillSince;

    if (!this.rise) {
      if (still >= NO_BREATHING_SECONDS && this.movement(now, NO_BREATHING_SECONDS) < MIN_BREATHING_DEGREES) {
        details.rule = 'no breathing';
        return 'outOfSync';
      }
      if (still < LEARN_SECONDS) return 'learning';
      const fit = fitPace(this.samples);
      details.steadiness = fit.steadiness;
      const angle = 0.5 * Math.atan2(2 * (fit.bCos * fit.gCos + fit.bSin * fit.gSin),
        fit.bCos ** 2 + fit.bSin ** 2 - fit.gCos ** 2 - fit.gSin ** 2);
      let beta = Math.cos(angle);
      let gamma = Math.sin(angle);
      let along = fit.bCos * beta + fit.gCos * gamma;
      let across = fit.bSin * beta + fit.gSin * gamma;
      // Tilt alone can't say which way is up, so trust the closer match to the circle
      if (along < 0) { beta = -beta; gamma = -gamma; along = -along; across = -across; }
      const late = Math.atan2(across, along);
      if (Math.hypot(along, across) >= MIN_TILT_DEGREES && fit.steadiness >= MIN_LEARN_STEADINESS && late <= MAX_LEARN_LATE && late >= -MAX_LEARN_EARLY) {
        this.rise = { beta, gamma };
        this.usualLag = late;
        this.usualSwing = 2 * Math.hypot(along, across);
        details.rule = 'learned';
        const { low, high } = this.reach(now - BREATH_SECONDS, now);
        if (high > low) this.usualSwing = Math.max(0.7 * this.usualSwing, Math.min(1.3 * this.usualSwing, high - low));
        return 'inSync';
      }
      if (still < GIVE_UP_LEARNING_SECONDS) return 'learning';
      details.rule = 'never matched';
      // Whether breathing at another pace or not at all, it isn't with the circle
      return 'outOfSync';
    }

    const breath = Math.floor(now / BREATH_SECONDS);
    if (this.movement(now, 3) > MOVING_ABOUT * this.usualSwing) this.movingSince ??= now;
    else this.movingSince = null;
    if (this.movingSince !== null && now - this.movingSince >= MOVING_ABOUT_SECONDS) {
      details.rule = 'moving about';
      return 'outOfSync';
    }
    if (this.restingBefore || still < FIRST_CHECK_SECONDS) return 'learning'; // Just started or knocked
    if (still >= STALL_SECONDS && this.movement(now, STALL_SECONDS) < STALL_SHARE * this.usualSwing) {
      this.breathFailed = breath;
      details.rule = 'holding';
      return 'outOfSync';
    }

    const wrong = this.wrongMove(now, still);
    if (wrong) {
      if (this.oppositeBreath !== breath && this.isOpposite(now)) {
        this.oppositeBreath = breath;
        if (++this.oppositeBreaths >= WRONG_WAY_BREATHS) {
          this.rise = { beta: -this.rise.beta, gamma: -this.rise.gamma };
          this.oppositeBreaths = 0;
          this.usualBreath = emptyBreath();
          this.usualLearnedTo = -Infinity;
          this.middle = null;
          details.rule = 'turned around';
          return 'inSync';
        }
      }
      this.breathFailed = breath;
      details.rule = wrong;
      return 'outOfSync';
    }

    if (still >= TIMING_FROM_SECONDS && this.samples.length > 20) { // Catches breathing that is only a little fast or slow
      const fit = fitPace(this.withoutEndRise());
      const along = fit.bCos * this.rise.beta + fit.gCos * this.rise.gamma;
      const across = fit.bSin * this.rise.beta + fit.gSin * this.rise.gamma;
      const swing = 2 * Math.hypot(along, across);
      const difference = Math.atan2(across, along) - this.usualLag;
      const lateness = Math.atan2(Math.sin(difference), Math.cos(difference));
      Object.assign(details, { lateness, swing, steadiness: fit.steadiness });
      if (swing > MIN_TIMING_SWING * this.usualSwing && fit.steadiness > MIN_TIMING_STEADINESS && (lateness > MAX_LATE || -lateness > MAX_EARLY)) {
        this.breathFailed = breath;
        details.rule = 'early or late';
        return 'outOfSync';
      }
      if (fit.steadiness < UNEVEN) {
        details.rule = 'uneven';
        return 'outOfSync';
      }
    }
    if (still >= LEARN_SECONDS && this.isUnusual(now, details)) {
      details.rule = 'unlike the usual breath';
      return 'outOfSync';
    }
    details.rule = 'in time';
    return 'inSync';
  }

  /** Lowest early in the breath that began at `start`, and highest around its top. */
  private reach(start: number, until: number) {
    let low = Infinity;
    let high = -Infinity;
    for (let at = 0; at <= 6.5 && start + at <= until; at += 0.5) {
      const height = this.heightAt(start + at);
      if (height === null) continue;
      if (at < 3) low = Math.min(low, height);
      if (at > 3.5) high = Math.max(high, height);
    }
    return { low, high };
  }

  /** The stomach falls while the circle breathes in. */
  private isOpposite(now: number): boolean {
    const start = Math.floor(now / BREATH_SECONDS) * BREATH_SECONDS;
    let high = -Infinity;
    for (let t = Math.max(start, 0.5); t <= Math.min(now, start + 2); t += 0.25) high = Math.max(high, this.heightAt(t) ?? -Infinity);
    return now - start <= 5.5 && high - this.heightAt(now)! > 0.3 * this.usualSwing;
  }

  /** Compares the stomach with the circle at the moments of a breath that tell most. */
  private wrongMove(now: number, still: number): string | null {
    const breath = Math.floor(now / BREATH_SECONDS);
    const start = breath * BREATH_SECONDS;
    const at = now - start;
    const known = now - still; // Nothing before this counts
    const swing = this.usualSwing;
    const height = this.heightAt(now);
    if (height === null) return null;

    let lowIn = Infinity; // Lowest while breathing in
    let highIn = -Infinity; // Highest while breathing in
    let top = -Infinity; // Highest as breathing in turns to breathing out
    let lowOut = Infinity; // Lowest while breathing out
    for (let t = Math.max(start, known + 0.5); t <= now; t += 0.25) {
      const h = this.heightAt(t);
      if (h === null) continue;
      const p = t - start;
      if (p <= 5.5) lowIn = Math.min(lowIn, h);
      if (p >= EARLY_OUT_FROM && p <= 5.5) highIn = Math.max(highIn, h);
      if (p >= 4 && p <= 6.75) top = Math.max(top, h);
      if (p >= EARLY_IN_FROM) lowOut = Math.min(lowOut, h);
    }

    if (at >= STILL_UP_FROM && at <= STILL_UP_UNTIL && known <= start - 4) {
      let lowest = Infinity; // As the last breath out ended
      for (let p = 7.5; p <= 10; p += 0.25) lowest = Math.min(lowest, this.heightAt(start - BREATH_SECONDS + p) ?? Infinity);
      if (height - lowest > STILL_UP_SHARE * swing) return 'breathing in too soon';
    }
    if (known <= start + 1 && at <= 5.5) {
      // Many breathe in as soon as they hear the chime, so by the new start they are already up
      const low = breath === 0 ? Math.min(lowIn, this.lowBefore) : lowIn;
      if (at >= BREATH_IN_SHOWS && height - low < BREATH_IN_SHARE * swing) return 'not breathing in';
      if (highIn - height > EARLY_OUT_SHARE * swing) return 'breathing out too soon';
    }
    if (known <= start + 4) {
      if (at >= EARLY_IN_FROM && at <= EARLY_IN_UNTIL && height - lowOut > EARLY_IN_SHARE * swing) return 'breathing in too soon';
    }

    // One whole breath in time: learn how deep it was
    if (at >= BREATH_OUT_SHOWS && this.breathDone !== breath && known <= start) {
      this.breathDone = breath;
      if (this.breathFailed !== breath) {
        this.oppositeBreaths = 0;
        this.usualSwing += DEPTH_SHARE * (Math.max(0.5 * swing, Math.min(1.6 * swing, top - lowIn)) - swing);
      }
    }
    return null;
  }

  /** Levels out a rise while the circle finishes breathing out, so it doesn't count as bad timing. */
  private withoutEndRise(): TiltSample[] {
    const { beta, gamma } = this.rise!; // One long, so heights are degrees
    let breath = -1;
    let lowest = Infinity;
    return this.samples.map(s => {
      if (s.time % BREATH_SECONDS < END_OF_BREATH_SECONDS) return s;
      const height = s.beta * beta + s.gamma * gamma;
      const thisBreath = Math.floor(s.time / BREATH_SECONDS);
      lowest = thisBreath === breath ? Math.min(lowest, height) : height;
      breath = thisBreath;
      const extra = height - lowest;
      return { ...s, beta: s.beta - extra * beta, gamma: s.gamma - extra * gamma };
    });
  }

  private average() {
    const total = this.samples.reduce((sum, s) => ({ beta: sum.beta + s.beta, gamma: sum.gamma + s.gamma }), { beta: 0, gamma: 0 });
    return { beta: total.beta / this.samples.length, gamma: total.gamma / this.samples.length };
  }

  /** How far the stomach has risen, from the half second before this time. */
  private heightAt(time: number): number | null {
    let sum = 0;
    let count = 0;
    for (const s of this.samples) {
      if (s.time <= time - 0.5 || s.time > time) continue;
      sum += s.beta * this.rise!.beta + s.gamma * this.rise!.gamma;
      count++;
    }
    return count > 0 ? sum / count : null;
  }

  /** The last seconds are unlike the same moment of this person's usual breath. */
  private isUnusual(now: number, details: CheckDetails): boolean {
    const average = this.average();
    const middle = average.beta * this.rise!.beta + average.gamma * this.rise!.gamma;
    this.middle = this.middle === null ? middle : this.middle + 0.01 * (middle - this.middle);

    const learnTo = Math.floor((now - USUAL_AFTER_SECONDS) * 2) / 2;
    if (learnTo > this.usualLearnedTo) {
      this.usualLearnedTo = learnTo;
      const height = this.heightAt(learnTo);
      if (height !== null) {
        const part = this.usualBreath[wrap(learnTo * 2, PARTS)];
        const share = Math.max(1 / (part.breaths + 1), NEWEST_SHARE);
        const difference = height - this.middle - part.height;
        part.spread = (1 - share) * (part.spread + share * difference ** 2);
        part.height += share * difference;
        part.breaths++;
      }
    }
    if (this.usualBreath.some(part => part.breaths < USUAL_BREATHS)) return false;

    let sum = 0;
    let count = 0;
    for (let time = now; time > now - UNUSUAL_SECONDS; time -= 0.5) {
      const height = this.heightAt(time);
      if (height === null) continue;
      const at = wrap(time * 2, PARTS);
      const before = this.usualBreath[Math.floor(at)];
      const after = this.usualBreath[(Math.floor(at) + 1) % PARTS];
      const mix = (a: number, b: number) => a + (at % 1) * (b - a);
      const spread = Math.sqrt(mix(before.spread, after.spread)) + LEAST_DIFFERENCE * this.usualSwing;
      sum += ((height - this.middle - mix(before.height, after.height)) / spread) ** 2;
      count++;
    }
    details.unusual = count > 0 ? Math.sqrt(sum / count) : 0;
    return details.unusual > MAX_UNUSUAL;
  }

  /** Degrees between the highest and lowest point lately, from half-second averages so jitter doesn't count. */
  private movement(now: number, seconds: number): number {
    const sums = new Map<number, { beta: number; gamma: number; count: number }>();
    for (const s of this.samples) {
      if (s.time <= now - seconds) continue;
      const part = Math.floor((now - s.time) * 2);
      const sum = sums.get(part) ?? { beta: 0, gamma: 0, count: 0 };
      sum.beta += s.beta;
      sum.gamma += s.gamma;
      sum.count++;
      sums.set(part, sum);
    }
    const parts = [...sums.values()].map(({ beta, gamma, count }) => ({ beta: beta / count, gamma: gamma / count }));
    if (this.rise) {
      const { beta, gamma } = this.rise;
      const along = parts.map(part => part.beta * beta + part.gamma * gamma);
      return Math.max(...along) - Math.min(...along);
    }
    const range = (values: number[]) => Math.max(...values) - Math.min(...values);
    return Math.hypot(range(parts.map(part => part.beta)), range(parts.map(part => part.gamma)));
  }
}
