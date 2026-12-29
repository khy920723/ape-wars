'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { NotFoundScreen } from '@/components/StatusScreens';

export default function NotFound() {
  const { t } = useI18n();
  return <NotFoundScreen t={t} />;
}
