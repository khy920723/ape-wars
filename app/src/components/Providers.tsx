'use client';

import React from 'react';
import { MockProvider } from '@/lib/mock/MockProvider';
import { I18nProvider } from '@/lib/i18n/I18nProvider';
import { AudioProvider } from '@/lib/audio/AudioProvider';
import { ToastProvider } from '@/components/ui';
import { HowToPlayProvider } from '@/components/HowToPlayModal';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MockProvider>
      <I18nProvider>
        <AudioProvider>
          <ToastProvider>
            <HowToPlayProvider>{children}</HowToPlayProvider>
          </ToastProvider>
        </AudioProvider>
      </I18nProvider>
    </MockProvider>
  );
}
