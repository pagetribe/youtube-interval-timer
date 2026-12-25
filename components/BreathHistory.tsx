import React from 'react';
import type { PastSession } from '../services/breathHistory';

const MAX_SHOWN = 30;
const COMPARED = 4; // One good or bad day shouldn't decide whether someone is improving
const SAME_WITHIN = 3;
const WIDTH = 300;
const LEFT = 32;

const average = (sessions: PastSession[]) => Math.round(sessions.reduce((sum, s) => sum + s.percent, 0) / sessions.length);
const formatDate = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

const describe = (sessions: PastSession[]): { title: string; detail: string } => {
  if (sessions.length < COMPARED * 2) {
    const left = COMPARED * 2 - sessions.length;
    return {
      title: `Latest session: ${sessions[sessions.length - 1].percent}% in time`,
      detail: `After ${left} more ${left === 1 ? 'session' : 'sessions'}, this shows whether you’re improving.`,
    };
  }
  const before = average(sessions.slice(0, COMPARED));
  const now = average(sessions.slice(-COMPARED));
  const title = now - before > SAME_WITHIN ? `You’re improving: ${before}% to ${now}%`
    : before - now > SAME_WITHIN ? `Down a little: ${before}% to ${now}%`
    : `Holding steady at ${now}%`;
  return { title, detail: 'The first four sessions shown beside your last four.' };
};

const BreathHistory: React.FC<{ history: PastSession[] }> = ({ history }) => {
  if (history.length === 0) return null;
  const shown = history.slice(-MAX_SHOWN);
  const { title, detail } = describe(shown);
  const x = (i: number) => (shown.length === 1 ? (LEFT + WIDTH) / 2 : LEFT + 6 + (i * (WIDTH - LEFT - 12)) / (shown.length - 1));
  const y = (percent: number) => 108 - percent;

  return (
    <div className="mt-4 rounded-2xl bg-gray-900 p-4 ring-1 ring-gray-800">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-sm text-gray-400">{detail}</p>
      <svg viewBox={`0 0 ${WIDTH} 130`} className="mt-3 w-full" role="img" aria-label="In time with the circle, session by session">
        {[0, 50, 100].map(percent => (
          <g key={percent}>
            <line x1={LEFT} x2={WIDTH} y1={y(percent)} y2={y(percent)} className="stroke-gray-800" />
            <text x="0" y={y(percent) + 4} fontSize="11" className="fill-gray-400">{percent}%</text>
          </g>
        ))}
        <polyline points={shown.map((s, i) => `${x(i)},${y(s.percent)}`).join(' ')} fill="none" strokeWidth="2.5" className="stroke-sky-400" />
        {shown.map((s, i) => <circle key={s.at} cx={x(i)} cy={y(s.percent)} r="3.5" className="fill-sky-400" />)}
        <text x={LEFT} y="127" fontSize="12" className="fill-gray-400">{formatDate(shown[0].at)}</text>
        {shown.length > 1 && <text x={WIDTH} y="127" fontSize="12" textAnchor="end" className="fill-gray-400">{formatDate(shown[shown.length - 1].at)}</text>}
      </svg>
    </div>
  );
};

export default BreathHistory;
