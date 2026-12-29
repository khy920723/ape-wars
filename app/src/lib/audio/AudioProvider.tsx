'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';
import { CARD_META, CardCode } from '@/lib/mock/data';
import { useMock } from '@/lib/mock/MockProvider';

export const AUDIO_MUTE_KEY = 'apewars.audio_muted';

const BGM_VOLUME = 0.36;
const SFX_VOLUME = 0.82;

const TRACKS = {
  lobby: '/audio/01-lobby-bgm.mp3',
  league: '/audio/02-league-ranking-bgm.mp3',
  trade: '/audio/03-trade-market-bgm.mp3',
  battle: '/audio/04-card-battle-bgm.mp3',
  result: '/audio/05-result-ending-bgm.mp3',
} as const;

interface AudioContextValue {
  muted: boolean;
  toggleMuted: () => void;
  playSfx: (code: CardCode) => void;
  cardBattleOpen: boolean;
  setCardBattle: (open: boolean) => void;
}

const AudioContext = createContext<AudioContextValue | null>(null);

export function AudioProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const { state } = useMock();
  const [muted, setMuted] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [visible, setVisible] = useState(true);
  const [cardBattleOpen, setCardBattleOpenState] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedTrackRef = useRef<string | null>(null);
  const loopFadeRef = useRef(false);
  const fadesRef = useRef(new WeakMap<HTMLAudioElement, () => void>());
  const unlockedRef = useRef(false);
  const mutedRef = useRef(false);
  const visibleRef = useRef(true);
  const sfxRef = useRef<Record<CardCode, HTMLAudioElement> | null>(null);

  unlockedRef.current = unlocked;
  mutedRef.current = muted;
  visibleRef.current = visible;

  const fade = useCallback(
    (audio: HTMLAudioElement, target: number, ms: number, onEnd?: () => void) => {
      const prev = fadesRef.current.get(audio);
      if (prev) prev();
      let raf = 0;
      let cancelled = false;
      const from = audio.volume;
      const start = performance.now();
      const tick = () => {
        if (cancelled) return;
        const p = Math.min(1, (performance.now() - start) / Math.max(1, ms));
        audio.volume = Math.max(0, Math.min(1, from + (target - from) * p));
        if (p < 1) {
          raf = requestAnimationFrame(tick);
        } else {
          fadesRef.current.delete(audio);
          onEnd?.();
        }
      };
      fadesRef.current.set(audio, () => {
        cancelled = true;
        cancelAnimationFrame(raf);
      });
      raf = requestAnimationFrame(tick);
    },
    [],
  );

  // Preload SFX wav files
  useEffect(() => {
    const map = {} as Record<CardCode, HTMLAudioElement>;
    (Object.keys(CARD_META) as CardCode[]).forEach((code) => {
      const a = new Audio(CARD_META[code].sfx);
      a.preload = 'auto';
      a.volume = SFX_VOLUME;
      map[code] = a;
    });
    sfxRef.current = map;
  }, []);

  // Restore mute preference
  useEffect(() => {
    try {
      const stored = localStorage.getItem(AUDIO_MUTE_KEY);
      if (stored === '1') setMuted(true);
    } catch {
      // ignore
    }
  }, []);

  // First user gesture unlocks audio (browser autoplay policy)
  useEffect(() => {
    const unlock = () => {
      if (!unlockedRef.current) {
        unlockedRef.current = true;
        setUnlocked(true);
      }
      const a = audioRef.current;
      if (a && a.paused && !mutedRef.current && visibleRef.current) {
        a.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('touchstart', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
  }, []);

  // Pause/fade when tab becomes hidden; resume/fade in when visible
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Resolve route track
  const baseTrack = useMemo<string | null>(() => {
    if (pathname.startsWith('/admin')) return null;
    if (pathname.startsWith('/leagues/')) {
      const parts = pathname.split('/');
      const leagueId = parts[2];
      const league = state.leagues.find((l) => l.id === leagueId);
      const closed = !!league && league.status === 'closed';
      const isTrade = parts[3] === 'trade';
      if (closed) return TRACKS.result;
      if (isTrade) return TRACKS.trade;
      return TRACKS.league;
    }
    return TRACKS.lobby;
  }, [pathname, state.leagues]);

  const desiredTrack = cardBattleOpen ? TRACKS.battle : baseTrack;

  useEffect(() => {
    const desired = desiredTrack;
    const shouldPlay = unlocked && !muted && visible && !!desired;

    if (loadedTrackRef.current !== desired) {
      const old = audioRef.current;
      if (old) {
        fade(old, 0, 650, () => old.pause());
      }
      audioRef.current = null;
      loadedTrackRef.current = desired;
      loopFadeRef.current = false;

      if (desired) {
        const audio = new Audio(desired);
        audio.preload = 'auto';
        audio.loop = false;
        audio.volume = 0;

        const onTime = () => {
          if (audioRef.current !== audio) return;
          if (audio.duration && isFinite(audio.duration)) {
            const remain = audio.duration - audio.currentTime;
            if (remain <= 0.9 && remain > 0.05 && !loopFadeRef.current) {
              loopFadeRef.current = true;
              fade(audio, 0, remain * 1000);
            }
          }
        };
        const onEnded = () => {
          loopFadeRef.current = false;
          if (audioRef.current !== audio) return;
          audio.currentTime = 0;
          audio.volume = 0;
          if (
            unlockedRef.current &&
            !mutedRef.current &&
            visibleRef.current &&
            audioRef.current === audio
          ) {
            audio
              .play()
              .then(() => fade(audio, BGM_VOLUME, 800))
              .catch(() => {});
          }
        };
        audio.addEventListener('timeupdate', onTime);
        audio.addEventListener('ended', onEnded);
        audioRef.current = audio;

        if (shouldPlay) {
          audio
            .play()
            .then(() => fade(audio, BGM_VOLUME, 800))
            .catch(() => {});
        }
      }
    } else if (desired) {
      const audio = audioRef.current;
      if (audio) {
        if (shouldPlay) {
          if (audio.paused) {
            loopFadeRef.current = false;
            audio
              .play()
              .then(() => fade(audio, BGM_VOLUME, 750))
              .catch(() => {});
          } else if (audio.volume < BGM_VOLUME - 0.01) {
            fade(audio, BGM_VOLUME, 600);
          }
        } else if (!audio.paused || audio.volume > 0.001) {
          fade(audio, 0, 600, () => audio.pause());
        }
      }
    } else {
      const audio = audioRef.current;
      if (audio && (!audio.paused || audio.volume > 0.001)) {
        fade(audio, 0, 500, () => audio.pause());
      }
    }
  }, [desiredTrack, unlocked, muted, visible, fade]);

  useEffect(() => {
    return () => {
      const a = audioRef.current;
      if (a) a.pause();
    };
  }, []);

  const toggleMuted = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      try {
        localStorage.setItem(AUDIO_MUTE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const playSfx = useCallback((code: CardCode) => {
    if (mutedRef.current) return;
    const a = sfxRef.current?.[code];
    if (!a) return;
    try {
      a.pause();
      a.currentTime = 0;
      a.volume = SFX_VOLUME;
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // ignore
    }
  }, []);

  const setCardBattle = useCallback((open: boolean) => {
    setCardBattleOpenState(open);
  }, []);

  const value: AudioContextValue = {
    muted,
    toggleMuted,
    playSfx,
    cardBattleOpen,
    setCardBattle,
  };

  return <AudioContext.Provider value={value}>{children}</AudioContext.Provider>;
}

export function useAudio() {
  const ctx = useContext(AudioContext);
  if (!ctx) throw new Error('useAudio must be used within AudioProvider');
  return ctx;
}
