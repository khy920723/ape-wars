'use client';

import React from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n/I18nProvider';

export function FooterNotice() {
  const { t } = useI18n();
  return (
    <footer className="fixed inset-x-0 bottom-0 z-[45] border-t-[3px] border-gold bg-navy px-3 py-2 text-center text-[12px] text-cream shadow-[0_-3px_0_0_#3A2C18] sm:text-[13px]">
      <span className="font-bold">{t('notice.short')}</span>
      <span className="mx-2 text-gold">✦</span>
      <Link href="/terms" className="text-gold underline decoration-dotted underline-offset-2">
        {t('notice.terms')}
      </Link>
    </footer>
  );
}

export default FooterNotice;
