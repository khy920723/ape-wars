import React from 'react';
import Header from '@/components/Header';
import FooterNotice from '@/components/FooterNotice';
import { SeasonLayer } from '@/components/SeasonLayer';
import { AntMarch, PageTransition, StockTicker } from '@/components/Juice';
import { LiveGuard } from '@/components/LiveGuard';

export default function FoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <StockTicker />
      <SeasonLayer />
      <AntMarch />
      <main className="mx-auto w-full max-w-[1180px] flex-1 px-3 pb-28 pt-4 sm:px-5 sm:pt-6">
        <LiveGuard>
          <PageTransition>{children}</PageTransition>
        </LiveGuard>
      </main>
      <FooterNotice />
    </div>
  );
}
