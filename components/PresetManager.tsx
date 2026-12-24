import React from 'react';
import { Preset } from '../types';
import { formatSecondsToTime } from '../services/timeService';

interface PresetManagerProps {
  presets: (Preset | null)[];
  isLoading: boolean;
  activePreset: Preset | null;
  onLoad: (slotIndex: number) => void;
}

const formatRange = (seconds: number[]): string => {
  const min = Math.min(...seconds);
  const max = Math.max(...seconds);
  return min === max ? `${min}s` : `${min}–${max}s`;
};

const describeTimer = ({ intervals, duration, cooldownDuration }: Preset): string => {
  // Intervals run: get ready, work, rest, work, rest...
  const work = intervals ? intervals.filter((_, i) => i % 2 !== 0) : [duration!];
  const rest = intervals ? intervals.filter((_, i) => i % 2 === 0 && i > 0) : [cooldownDuration!];
  return [
    work.length > 0 && `${formatRange(work)} work`,
    rest.length > 0 && `${formatRange(rest)} rest`,
  ].filter(Boolean).join(' · ');
};

const PresetManager: React.FC<PresetManagerProps> = ({ presets, isLoading, activePreset, onLoad }) => {
  return (
    <section className="w-full max-w-4xl px-4 pb-8 pt-6">
      <h1 className="mb-4 text-2xl font-bold">{activePreset ? 'Workouts' : 'Pick a workout'}</h1>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {presets.map((preset, index) => {
          if (!preset) {
            return isLoading ? <div key={index} className="h-28 animate-pulse rounded-2xl bg-gray-900 md:h-64" /> : null;
          }
          const isActive = preset === activePreset;
          return (
            <button
              key={index}
              type="button"
              onClick={() => onLoad(index)}
              className={`flex w-full items-center gap-4 rounded-2xl bg-gray-900 p-3 text-left ring-1 transition-colors hover:bg-gray-800 active:bg-gray-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-green-400 md:flex-col md:items-stretch ${isActive ? 'ring-2 ring-green-400' : 'ring-gray-800'}`}
            >
              <img
                src={`https://i.ytimg.com/vi/${preset.videoId}/hqdefault.jpg`}
                alt=""
                className="aspect-video w-32 flex-shrink-0 rounded-lg bg-gray-800 object-cover md:w-full"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-balance font-semibold leading-snug">{preset.title}</span>
                <span className="mt-2 block text-sm font-medium text-green-400">{describeTimer(preset)}</span>
                <span className="mt-1 block text-sm text-gray-400">
                  {isActive ? 'Playing now' : `Timer starts at ${preset.triggerTimestamp < 60 ? `0:${String(preset.triggerTimestamp).padStart(2, '0')}` : formatSecondsToTime(preset.triggerTimestamp)}`}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default PresetManager;
