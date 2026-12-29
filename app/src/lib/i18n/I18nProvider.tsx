'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import ko from '@/i18n/ko.json';
import en from '@/i18n/en.json';
import zh from '@/i18n/zh.json';
import ja from '@/i18n/ja.json';
import es from '@/i18n/es.json';
import type { Lang } from '@/lib/mock/data';

type Dict = Record<string, string>;

export const LANGS: { code: Lang; label: string }[] = [
  { code: 'ko', label: '한국어' },
  { code: 'en', label: 'EN' },
  { code: 'zh', label: '中文' },
  { code: 'ja', label: '日本語' },
  { code: 'es', label: 'ES' },
];

const DICTS: Record<Lang, Dict> = {
  ko: ko as Dict,
  en: en as Dict,
  zh: zh as Dict,
  ja: ja as Dict,
  es: es as Dict,
};

const LANG_KEY = 'apewars.lang';

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  formatWon: (n: number) => string;
  formatNumber: (n: number) => string;
  formatPct: (n: number) => string;
  changeClass: (n: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function formatNumber(n: number) {
  const neg = n < 0;
  const abs = Math.abs(Math.round(n));
  const s = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return neg ? `-${s}` : s;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('ko');

  useEffect(() => {
    try {
      const stored = localStorage.getItem(LANG_KEY);
      if (stored && (['ko', 'en', 'zh', 'ja', 'es'] as string[]).includes(stored)) {
        setLangState(stored as Lang);
        document.documentElement.lang = stored;
        return;
      }
      const m = document.cookie.match(/(?:^|;\s*)lang=([^;]+)/);
      if (m && (['ko', 'en', 'zh', 'ja', 'es'] as string[]).includes(m[1])) {
        setLangState(m[1] as Lang);
        document.documentElement.lang = m[1];
      }
    } catch {
      // ignore
    }
  }, []);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
      document.cookie = `lang=${next}; path=/; max-age=31536000; SameSite=Lax`;
      document.documentElement.lang = next;
    } catch {
      // ignore
    }
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      let text = DICTS[lang][key];
      if (text === undefined) text = DICTS.ko[key];
      if (text === undefined) text = key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          text = text.split(`{${k}}`).join(String(v));
        }
      }
      return text;
    },
    [lang],
  );

  const formatWon = useCallback(
    (n: number) => (lang === 'ko' ? `${formatNumber(n)}원` : `₩${formatNumber(n)}`),
    [lang],
  );

  const formatPct = useCallback((n: number) => {
    const sign = n > 0 ? '+' : '';
    return `${sign}${n.toFixed(2)}%`;
  }, []);

  const changeClass = useCallback((n: number) => {
    if (n > 0) return 'text-up';
    if (n < 0) return 'text-down';
    return 'text-muted';
  }, []);

  const value: I18nContextValue = {
    lang,
    setLang,
    t,
    formatWon,
    formatNumber,
    formatPct,
    changeClass,
  };

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
