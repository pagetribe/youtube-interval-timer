import React, { useState } from 'react';
import { BreathSession, circleAt, POINTS_PER_SECOND } from '../services/breathSession';

const MAX_ROWS = 12; // Longer sessions put more minutes on each row, so it stays about one screen tall
const WIDTH = 300;

interface WaveProps {
  session: BreathSession;
  from: number;
  to: number;
  height: number;
  strokeWidth: number;
  showCircle?: boolean;
}

const Wave: React.FC<WaveProps> = ({ session, from, to, height, strokeWidth, showCircle }) => {
  const x = (seconds: number) => (((seconds - from) / (to - from)) * WIDTH).toFixed(1);
  const y = (value: number) => (height / 2 - (value / 1.15) * (height / 2 - strokeWidth)).toFixed(1);

  const first = Math.round((from / session.stretch) * POINTS_PER_SECOND);
  const last = Math.min(session.line.length - 1, Math.round((to / session.stretch) * POINTS_PER_SECOND));
  const parts: { drifted: boolean; points: string[] }[] = [];
  const circle: string[] = [];
  for (let i = first; i <= last; i++) {
    const circleSeconds = i / POINTS_PER_SECOND;
    const seconds = circleSeconds * session.stretch;
    const point = `${x(seconds)},${y(session.line[i])}`;
    let part = parts[parts.length - 1];
    if (!part || part.drifted !== session.drifted[i]) {
      part?.points.push(point); // Join the two colours
      part = { drifted: session.drifted[i], points: [] };
      parts.push(part);
    }
    part.points.push(point);
    circle.push(`${x(seconds)},${y(circleAt(circleSeconds, session.resets))}`);
  }

  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} className="block w-full min-w-0 flex-1" aria-hidden="true">
      {showCircle && <polyline points={circle.join(' ')} fill="none" strokeWidth="1.2" strokeDasharray="4 3" className="stroke-gray-500" />}
      {parts.map((part, i) => (
        <polyline key={i} points={part.points.join(' ')} fill="none" strokeWidth={strokeWidth} strokeLinejoin="round" className={part.drifted ? 'stroke-amber-400' : 'stroke-sky-400'} />
      ))}
    </svg>
  );
};

const BreathResult: React.FC<{ session: BreathSession }> = ({ session }) => {
  const minutes = Math.max(1, Math.ceil((session.seconds * session.stretch) / 60 - 0.1)); // Ignore a last few seconds
  const minutesPerRow = Math.ceil(minutes / MAX_ROWS);
  const rows = Array.from({ length: Math.ceil(minutes / minutesPerRow) }, (_, i) => {
    const firstMinute = i * minutesPerRow + 1;
    const lastMinute = Math.min(minutes, firstMinute + minutesPerRow - 1);
    return {
      from: (firstMinute - 1) * 60,
      to: (firstMinute - 1 + minutesPerRow) * 60,
      label: firstMinute === lastMinute ? `${firstMinute}` : `${firstMinute}–${lastMinute}`,
    };
  });
  const [chosen, setChosen] = useState(rows.length - 1);
  const row = rows[Math.min(chosen, rows.length - 1)];

  return (
    <>
      <h3 className="mt-4 text-sm font-semibold">{row.label.includes('–') ? 'Minutes' : 'Minute'} {row.label}</h3>
      <Wave session={session} from={row.from} to={row.to} height={86} strokeWidth={2} showCircle />
      <p className="mt-1 flex gap-4 text-sm">
        <span className="text-sky-400">— You</span>
        <span className="text-amber-400">— Drifted</span>
        <span className="text-gray-400">- - Circle</span>
      </p>
      {rows.length > 1 && (
        <>
          <h3 className="mt-4 text-sm font-semibold">Every minute</h3>
          <p className="mb-1 text-sm text-gray-400">Tap one to see it bigger.</p>
          {rows.map((r, i) => (
            <button
              key={r.label}
              type="button"
              aria-pressed={r === row}
              onClick={() => setChosen(i)}
              className={`flex w-full items-center gap-2 rounded-lg px-1 py-1 ${r === row ? 'bg-gray-800' : ''}`}
            >
              <span className={`flex-shrink-0 text-right text-xs text-gray-400 ${minutesPerRow > 1 ? 'w-9' : 'w-4'}`}>{r.label}</span>
              <Wave session={session} from={r.from} to={r.to} height={28} strokeWidth={1.5} />
            </button>
          ))}
        </>
      )}
    </>
  );
};

export default BreathResult;
