'use client';

import React from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n/I18nProvider';

export default function TermsPage() {
  const { t } = useI18n();
  const paragraphs = ['terms.p1', 'terms.p2', 'terms.p3', 'terms.p4', 'terms.p5', 'terms.p6'];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="pixel-panel p-5 sm:p-6">
        <h1 className="mb-4 font-display text-2xl font-bold text-navy">📜 {t('terms.title')}</h1>
        <div className="space-y-3 text-sm leading-relaxed text-[#3A2C18]">
          {paragraphs.map((key) => (
            <p key={key} className="border-b-2 border-dashed border-[#D8C79E] pb-3">
              {t(key)}
            </p>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <Link href="/" className="pixel-btn pixel-btn-cream">
            ← {t('terms.back')}
          </Link>
        </div>
      </div>
    </div>
  );
}
