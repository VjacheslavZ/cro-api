import { renderHook } from '@testing-library/react';

import { useSound } from './useSound';

interface FakeAudio {
  src: string;
  preload: string;
  currentTime: number;
  play: jest.Mock;
  pause: jest.Mock;
}

/**
 * Replaces `window.Audio` with a constructor that returns a fake element. The fake
 * `play` records `currentTime` at call time, then moves it to 0.4 to simulate progress.
 */
function installFakeAudio(playImpl: () => unknown = () => Promise.resolve()) {
  const instances: FakeAudio[] = [];
  const timesAtPlay: number[] = [];
  const ctor = jest.spyOn(window, 'Audio').mockImplementation((src?: string) => {
    const audio: FakeAudio = {
      src: src ?? '',
      preload: '',
      currentTime: 0,
      play: jest.fn(() => {
        timesAtPlay.push(audio.currentTime);
        audio.currentTime = 0.4;
        return playImpl();
      }),
      pause: jest.fn(),
    };
    instances.push(audio);
    return audio as unknown as HTMLAudioElement;
  });
  return { ctor, instances, timesAtPlay };
}

describe('useSound', () => {
  const originalAudio = window.Audio;

  afterEach(() => {
    jest.restoreAllMocks();
    window.Audio = originalAudio;
  });

  it('creates one audio element and restarts playback from 0 on every play', () => {
    const { ctor, instances, timesAtPlay } = installFakeAudio();
    const { result } = renderHook(() => useSound('/sounds/error.mp3'));

    result.current.play();
    result.current.play();

    expect(ctor).toHaveBeenCalledTimes(1);
    expect(ctor).toHaveBeenCalledWith('/sounds/error.mp3');
    expect(instances[0].preload).toBe('auto');
    expect(instances[0].play).toHaveBeenCalledTimes(2);
    expect(timesAtPlay).toEqual([0, 0]);
  });

  it('does not throw and handles the rejection when play() rejects', () => {
    const catchSpies: jest.SpyInstance[] = [];
    installFakeAudio(() => {
      const rejected = Promise.reject(new DOMException('', 'NotAllowedError'));
      catchSpies.push(jest.spyOn(rejected, 'catch'));
      return rejected;
    });
    const { result } = renderHook(() => useSound('/sounds/error.mp3'));

    expect(() => result.current.play()).not.toThrow();
    expect(catchSpies).toHaveLength(1);
    expect(catchSpies[0]).toHaveBeenCalledTimes(1);
  });

  it('does not throw when play() throws synchronously, when the Audio constructor throws, or when Audio is undefined', () => {
    installFakeAudio(() => {
      throw new Error('play failed');
    });
    const syncThrow = renderHook(() => useSound('/sounds/error.mp3'));
    expect(() => syncThrow.result.current.play()).not.toThrow();
    syncThrow.unmount();

    jest.restoreAllMocks();
    jest.spyOn(window, 'Audio').mockImplementation(() => {
      throw new Error('no audio');
    });
    const ctorThrow = renderHook(() => useSound('/sounds/error.mp3'));
    expect(() => ctorThrow.result.current.play()).not.toThrow();
    ctorThrow.unmount();

    jest.restoreAllMocks();
    // @ts-expect-error -- simulate an environment without HTMLAudioElement
    delete window.Audio;
    const noAudio = renderHook(() => useSound('/sounds/error.mp3'));
    expect(() => noAudio.result.current.play()).not.toThrow();
    noAudio.unmount();
  });

  it('pauses on unmount and ignores play() afterwards', () => {
    const { ctor, instances } = installFakeAudio();
    const { result, unmount } = renderHook(() => useSound('/sounds/error.mp3'));
    const { play } = result.current;

    unmount();

    expect(instances[0].pause).toHaveBeenCalledTimes(1);
    play();
    expect(ctor).toHaveBeenCalledTimes(1);
    expect(instances[0].play).not.toHaveBeenCalled();
  });
});
