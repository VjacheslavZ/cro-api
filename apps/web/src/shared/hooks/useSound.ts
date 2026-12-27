import { useCallback, useEffect, useRef } from 'react';

/**
 * Plays a short UI sound from `src` (an imported asset URL). One `HTMLAudioElement` is
 * created per mounted component and preloaded, so the first `play()` starts without a
 * network delay. Each `play()` restarts the sound from the beginning, even while it is
 * still playing. Playback failures (autoplay policy, no `Audio` support) are swallowed:
 * a UI sound is a nice-to-have and must never break the caller. After unmount, or when
 * `src` changes, the old element is paused and a stale `play()` does nothing.
 * Not tied to `preferences.speechEnabled` (that setting controls text-to-speech only).
 */
export function useSound(src: string): { play: () => void } {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (typeof Audio === 'undefined') return;
    let audio: HTMLAudioElement;
    try {
      audio = new Audio(src);
      audio.preload = 'auto';
    } catch {
      return;
    }
    audioRef.current = audio;
    return () => {
      try {
        audio.pause();
      } catch {
        // Ignore: nothing to clean up if the element cannot pause.
      }
      if (audioRef.current === audio) audioRef.current = null;
    };
  }, [src]);

  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      audio.currentTime = 0;
      const result = audio.play() as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {
      // Ignore: a failed UI sound must not interrupt the caller.
    }
  }, []);

  return { play };
}
