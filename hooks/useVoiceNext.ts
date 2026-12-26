import { useEffect, useRef, useState } from 'react';

type VoiceStatus = 'off' | 'listening' | 'blocked' | 'unavailable';

const RESTART_DELAY_MS = 300;

/** Android plays its own blip when the microphone comes on or goes off. Websites can't stop it. */
export const MICROPHONE_BLIPS = /Android/i.test(navigator.userAgent);

/** Listens for the spoken word "next" only while `active`; the microphone is off otherwise. */
export const useVoiceNext = (active: boolean, onNext: () => void): VoiceStatus => {
  const [status, setStatus] = useState<VoiceStatus>('off');
  const onNextRef = useRef(onNext);

  useEffect(() => {
    onNextRef.current = onNext;
  });

  useEffect(() => {
    if (!active) return;

    const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Recognition) {
      setStatus('unavailable');
      return;
    }

    let stopped = false;
    let restartTimer: number | undefined;
    const recognition = new Recognition();
    recognition.lang = 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true; // React before the sentence is finished

    const fail = (reason: VoiceStatus) => {
      stopped = true;
      setStatus(reason);
    };

    const start = () => {
      if (stopped) return;
      try {
        recognition.start();
      } catch (e) {
        console.error('Could not start listening:', e);
        fail('unavailable');
      }
    };

    recognition.onstart = () => {
      if (!stopped) setStatus('listening');
    };

    recognition.onresult = (event: any) => {
      if (stopped) return;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (/\bnext\b/i.test(event.results[i][0].transcript)) {
          stopped = true;
          recognition.abort();
          setStatus('off');
          onNextRef.current();
          return;
        }
      }
    };

    recognition.onerror = (event: any) => {
      if (stopped) return;
      if (event.error === 'not-allowed') {
        fail('blocked');
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        console.error('Speech recognition error:', event.error);
        fail('unavailable');
      }
    };

    // Phones stop listening after a short silence, so start again while still active
    recognition.onend = () => {
      if (!stopped) restartTimer = window.setTimeout(start, RESTART_DELAY_MS);
    };

    start();

    return () => {
      stopped = true;
      clearTimeout(restartTimer);
      recognition.abort();
      setStatus('off');
    };
  }, [active]);

  return status;
};
