import React, { useEffect, useState } from 'react';

/** Coherent breathing: 5.5 seconds in, 5.5 seconds out. The pace lives in src/index.css. */
const BreathingGuide: React.FC = () => {
  const [isOn, setIsOn] = useState(false);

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
      <h2 className="mb-4 text-2xl font-bold">Breathing</h2>
      <button
        type="button"
        onClick={() => setIsOn(on => !on)}
        className="flex w-full flex-col items-center gap-4 rounded-2xl bg-gray-900 p-6 ring-1 ring-gray-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-green-400"
      >
        <span className="relative flex h-56 w-56 items-center justify-center">
          <span className={`absolute inset-0 rounded-full bg-sky-500/30 ring-2 ring-sky-400 ${isOn ? 'breathe-circle' : 'scale-[0.55]'}`} />
          {isOn ? (
            <>
              <span className="breathe-in absolute text-lg font-semibold">Breathe in</span>
              <span className="breathe-out absolute text-lg font-semibold">Breathe out</span>
            </>
          ) : (
            <span className="relative text-lg font-semibold">Start</span>
          )}
        </span>
        <span className="text-sm text-gray-400">{isOn ? 'Tap to stop' : 'Tap to start'}</span>
      </button>
    </section>
  );
};

export default BreathingGuide;
