'use client';

import React, { useEffect, useState } from 'react';
import { ErrorScreen } from '@/components/StatusScreens';
import ko from '@/i18n/ko.json';
import en from '@/i18n/en.json';
import zh from '@/i18n/zh.json';
import ja from '@/i18n/ja.json';
import es from '@/i18n/es.json';

type Lang = 'ko' | 'en' | 'zh' | 'ja' | 'es';
const LANGS: Lang[] = ['ko', 'en', 'zh', 'ja', 'es'];
const DICTS: Record<Lang, Record<string, string>> = {
  ko: ko as Record<string, string>,
  en: en as Record<string, string>,
  zh: zh as Record<string, string>,
  ja: ja as Record<string, string>,
  es: es as Record<string, string>,
};
const LANG_KEY = 'apewars.lang';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [lang, setLang] = useState<Lang>('ko');

  useEffect(() => {
    try {
      const stored = localStorage.getItem(LANG_KEY);
      if (stored && LANGS.includes(stored as Lang)) setLang(stored as Lang);
    } catch {
      // 저장된 언어를 읽지 못하면 한국어로 표시
    }
  }, []);

  // 스택 트레이스·오류 메시지는 화면에 노출하지 않는다.
  void error;

  const dict = DICTS[lang] ?? DICTS.ko;
  const t = (key: string) => dict[key] ?? DICTS.ko[key] ?? key;

  return (
    <html lang={lang}>
      <body style={{ margin: 0, backgroundColor: '#FDF6E3' }}>
        <ErrorScreen t={t} onRetry={() => reset()} />
      </body>
    </html>
  );
}
