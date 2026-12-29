'use client';

import React, { useEffect, useState } from 'react';
import { useMock } from '@/lib/mock/MockProvider';
import { ToggleSwitch, useToast } from '@/components/ui';
import { CardIcon } from '@/components/PixelSprite';
import { CARD_NAMES_KO } from '@/lib/adminLabels';
import { CARD_CODES, type CardType } from '@/lib/mock/data';
import { CountUp } from '@/components/Juice';

const DEFAULT_PROBS: Record<string, number> = {
  order_block: 15,
  stock_lock: 20,
  cash_freeze: 20,
  fee_bomb: 15,
  shield: 15,
  peek: 15,
};

export default function AdminCardsPage() {
  const { state, hydrated, saveCardTypes } = useMock();
  const { showToast } = useToast();
  const [draft, setDraft] = useState<CardType[]>(() =>
    state.cardTypes.map((c) => ({ ...c })),
  );
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated && !initialized) {
      setDraft(state.cardTypes.map((c) => ({ ...c })));
      setInitialized(true);
    }
  }, [hydrated, initialized, state.cardTypes]);

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center font-pixel text-sm">불러오는 중...</div>;
  }

  const enabledSum = draft
    .filter((c) => c.isEnabled)
    .reduce((sum, c) => sum + (Number(c.probability) || 0), 0);
  const sumValid = Math.abs(enabledSum - 100) < 1e-6;
  const hasEnabled = draft.some((c) => c.isEnabled);

  const update = (code: string, patch: Partial<CardType>) => {
    setError(null);
    setDraft((prev) =>
      prev.map((c) => (c.code === code ? { ...c, ...patch } : c)),
    );
  };

  const onSave = async () => {
    if (!sumValid) {
      setError('켜진 카드 확률 합이 100%여야 저장할 수 있어요.');
      return;
    }
    const res = await saveCardTypes(draft);
    if (res.ok) {
      setError(null);
      showToast('저장했어요. 바꾼 확률은 다음 카드 배분부터 적용돼요.');
    } else {
      setError('켜진 카드 확률 합이 100%여야 저장할 수 있어요.');
    }
  };

  const resetDefaults = () => {
    setError(null);
    setDraft(
      CARD_CODES.map((code) => ({
        code,
        probability: DEFAULT_PROBS[code],
        isEnabled: true,
      })),
    );
  };

  const savedSum = state.cardTypes
    .filter((c) => c.isEnabled)
    .reduce((s, c) => s + c.probability, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-navy">🃏 카드 확률 설정 (B12)</h1>
        <span className="font-pixel text-[11px] text-[#6B5A42]">
          저장된 ON 합계 <CountUp value={savedSum} suffix="%" /> · 카드 6종
        </span>
      </div>

      <div className="pixel-panel space-y-4 p-4 sm:p-5">
        <div className="border-2 border-[#B99A5B] bg-[#FDF1D7] p-3 text-xs leading-relaxed text-[#5A4A35]">
          · 카드별 ON/OFF 토글과 뽑기 확률(%)을 정합니다. OFF이거나 0%인 카드는 나오지 않아요.<br />
          · <b className="text-navy">켜진(ON) 카드 확률 총합이 정확히 100%일 때만 저장</b>할 수 있어요(D-083).<br />
          · 바꾼 확률은 다음 카드 배분부터 적용되고, FO 카드 화면에 ON 카드 확률이 공개돼요(D-089).<br />
          · 저장하면 개입 기록(admin_actions)에 남아요.
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                <th className="px-3 py-2 text-left">카드</th>
                <th className="px-3 py-2 text-center">ON / OFF</th>
                <th className="px-3 py-2 text-right">확률 (%)</th>
                <th className="px-3 py-2 text-left">동작</th>
              </tr>
            </thead>
            <tbody>
              {draft.map((card) => (
                <tr
                  key={card.code}
                  className={`border-b-2 border-dashed border-[#D8C79E] ${
                    card.isEnabled ? '' : 'opacity-60'
                  }`}
                >
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="border-2 border-[#3A2C18] bg-[#FFFDF5] p-1">
                        <CardIcon code={card.code} size={30} />
                      </div>
                      <div>
                        <div className="font-bold text-navy">{CARD_NAMES_KO[card.code]}</div>
                        <div className="font-pixel text-[10px] text-[#6B5A42]">{card.code}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-center">
                      <ToggleSwitch
                        checked={card.isEnabled}
                        onChange={(next) => update(card.code, { isEnabled: next })}
                        label={`${CARD_NAMES_KO[card.code]} ON/OFF`}
                      />
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      disabled={!card.isEnabled}
                      value={card.probability}
                      onChange={(e) =>
                        update(card.code, {
                          probability:
                            e.target.value === '' ? 0 : Number(e.target.value),
                        })
                      }
                      className="pixel-input w-24 text-right font-display text-lg font-bold disabled:bg-[#E8DFC8]"
                      aria-label={`${CARD_NAMES_KO[card.code]} 확률`}
                    />
                    <span className="ml-1 font-bold text-navy">%</span>
                  </td>
                  <td className="px-3 py-2.5 font-pixel text-[10px] text-[#6B5A42]">
                    {card.isEnabled
                      ? card.probability > 0
                        ? '뽑기 후보에 포함'
                        : 'ON이지만 0%라 나오지 않음'
                      : 'OFF: 나오지 않음'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t-[3px] border-[#3A2C18] pt-3">
          <div>
            <div className="font-pixel text-[11px] text-[#5A4A35]">켜진(ON) 카드 확률 합계</div>
            <div
              className={`font-display text-3xl font-bold ${
                sumValid ? 'text-[#2E7D32]' : 'text-up'
              }`}
            >
              {enabledSum}% <span className="text-base text-[#6B5A42]">/ 100%</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="pixel-btn pixel-btn-cream" onClick={resetDefaults}>
              기본값으로 되돌리기
            </button>
            <button
              type="button"
              className="pixel-btn"
              disabled={!sumValid}
              onClick={onSave}
            >
              💾 저장
            </button>
          </div>
        </div>

        {(!sumValid || error) && (
          <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
            {error ?? '켜진 카드 확률 합이 100%여야 저장할 수 있어요.'}
            {!hasEnabled && ' (ON인 카드가 없어요)'}
          </div>
        )}
        {sumValid && !error && (
          <div className="border-2 border-[#2E7D32] bg-[#E8F5E9] px-3 py-2 text-xs font-bold text-[#1B5E20]">
            ✓ 합계가 정확히 100%예요. 저장할 수 있습니다.
          </div>
        )}
      </div>
    </div>
  );
}
