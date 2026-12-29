'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { LoadingScreen } from '@/components/StatusScreens';

export default function Loading() {
  const { t } = useI18n();
  return <LoadingScreen t={t} />;
}
