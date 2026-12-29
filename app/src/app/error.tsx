'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { ErrorScreen } from '@/components/StatusScreens';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t } = useI18n();
  // 스택 트레이스·오류 메시지는 화면에 노출하지 않는다.
  void error;
  return <ErrorScreen t={t} onRetry={() => reset()} />;
}
