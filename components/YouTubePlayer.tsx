
import React, { useEffect, useRef } from 'react';
import type { YT } from '../types';

interface YouTubePlayerProps {
  videoId: string;
  onPlayerReady: (player: YT.Player) => void;
  onStateChange: (state: YT.PlayerState) => void;
}

const PLAYER_CONTAINER_ID = 'youtube-player-container';

const YouTubePlayer: React.FC<YouTubePlayerProps> = ({ videoId, onPlayerReady, onStateChange }) => {
  const playerRef = useRef<YT.Player | null>(null);

  useEffect(() => {
const setupPlayer = () => {
      if (playerRef.current) {
        playerRef.current.destroy();
      }
      if (window.YT && window.YT.Player) {
        playerRef.current = new window.YT.Player(PLAYER_CONTAINER_ID, {
          videoId: videoId,
          playerVars: {
            autoplay: 1,
            controls: 1,
            rel: 0,
            modestbranding: 1, // Helps minimize YouTube branding and overlays
            mute: 1, // Mutes the video by default
            cc_load_policy: 3, // Force-disable hint (can use 3 or 0)
          },
          events: {
            onReady: (event) => {
              // Attempt to programmatically unload captions on start
              try {
                event.target.unloadModule("captions");
                event.target.unloadModule("cc");
              } catch (e) {
                // Ignore if the module isn't active yet
              }
              onPlayerReady(event.target);
            },
            onStateChange: (event) => {
              // If the state changes to PLAYING (value 1), turn off captions
              const isPlaying = event.data === (window.YT.PlayerState?.PLAYING ?? 1);
              if (isPlaying) {
                try {
                  event.target.unloadModule("captions");
                  event.target.unloadModule("cc");
                } catch (e) {
                  // Ignore if the module can't be unloaded
                }
              }
              onStateChange(event.data);
            },
          },
        });
      }
    };
    
    if (!window.YT) {
      // If YT API is not loaded, load it
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      window.onYouTubeIframeAPIReady = () => {
        setupPlayer();
      };
      const firstScriptTag = document.getElementsByTagName('script')[0];
      firstScriptTag.parentNode?.insertBefore(tag, firstScriptTag);
    } else {
      setupPlayer();
    }

    return () => {
      playerRef.current?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  return (
    <div className="w-full aspect-video bg-black rounded-lg overflow-hidden shadow-2xl border border-gray-700 mb-4">
      <div id={PLAYER_CONTAINER_ID} className="w-full h-full"></div>
    </div>
  );
};

export default YouTubePlayer;