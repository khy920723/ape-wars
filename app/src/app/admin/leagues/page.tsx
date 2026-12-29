'use client';

import React, { useState } from 'react';
import { useMock } from '@/lib/mock/MockProvider';
import { Modal, useToast } from '@/components/ui';
import { ACTION_LABELS } from '@/lib/adminLabels';
import { CountUp } from '@/components/Juice';

type ModalState = { type: 'close' | 'delete'; leagueId: string; leagueName: string } | null;

export default function AdminLeaguesPage() {
  const {
    state,
    hydrated,
    isLive,
    adminDashboard,
    getUser,
    getMembers,
    forceCloseLeague,
    deleteLeague,
  } = useMock();
  const { showToast } = useToast();
  const [modal, setModal] = useState<ModalState>(null);
  const [reason, setReason] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center font-pixel text-sm">불러오는 중...</div>;
  }

  // 실연동: /api/admin/dashboard가 내려준 전체 리그 목록·개입 기록을 쓴다(service_role 조회)
  const leagueRows = isLive
    ? (adminDashboard?.leaguesList ?? []).map((l) => ({
        id: l.id,
        name: l.name,
        inviteCode: l.inviteCode,
        ownerLabel: l.ownerNickname || l.ownerId,
        status: l.status,
        closedReason: l.closedReason,
        forceClosed: l.forceClosed,
        createdAt: l.createdAt,
        humans: l.humans,
        bots: l.bots,
        total: l.humans + l.bots,
        leagueType: l.leagueType,
      }))
    : state.leagues.map((league) => {
        const members = getMembers(league.id);
        const owner = getUser(league.ownerId);
        const humans = members.filter((m) => !getUser(m.userId)?.isBot).length;
        const bots = members.length - humans;
        return {
          id: league.id,
          name: league.name,
          inviteCode: league.inviteCode,
          ownerLabel: owner?.nickname ?? league.ownerId,
          status: league.status,
          closedReason: league.closedReason ?? null,
          forceClosed: !!league.forceClosed,
          createdAt: league.createdAt,
          humans,
          bots,
          total: members.length,
          leagueType: league.leagueType,
        };
      });
  const actionRows = isLive ? adminDashboard?.actions ?? [] : state.admin.actions;

  const openModal = (type: 'close' | 'delete', leagueId: string, leagueName: string) => {
    setModal({ type, leagueId, leagueName });
    setReason('');
    setModalError(null);
  };

  const confirmModal = async () => {
    if (!modal) return;
    if (!reason.trim()) {
      setModalError('사유를 입력해 주세요.');
      return;
    }
    if (modal.type === 'close') {
      const res = await forceCloseLeague(modal.leagueId, reason);
      if (res.ok) {
        showToast(`강제 중지했어요: ${modal.leagueName}`);
        setModal(null);
      } else if (res.error === 'already_closed') {
        setModalError('이미 마감된 리그예요.');
      } else if (res.error === 'not_found') {
        setModalError('리그를 찾을 수 없어요.');
      } else {
        setModalError('기록을 남기지 못해 실행하지 않았어요.');
      }
    } else {
      const res = await deleteLeague(modal.leagueId, reason);
      if (res.ok) {
        showToast(`방을 삭제했어요: ${modal.leagueName}`);
        setModal(null);
      } else if (res.error === 'not_forced') {
        setModalError('강제 중지(마감)된 방만 삭제할 수 있어요.');
      } else if (res.error === 'reason_required') {
        setModalError('사유를 입력해 주세요.');
      } else if (res.error === 'not_found') {
        setModalError('리그를 찾을 수 없어요.');
      } else {
        setModalError('기록을 남기지 못해 실행하지 않았어요.');
      }
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-navy">🏁 리그 관리</h1>
        <span className="font-pixel text-[11px] text-[#6B5A42]">
          남은 방 <CountUp value={leagueRows.length} />개 · 강제 중지·삭제는 사유 필수(D-056·D-084)
        </span>
      </div>

      <section className="pixel-panel p-4">
        <div className="mb-2 font-display font-bold text-navy">전체 리그 목록</div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-sm">
            <thead>
              <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                <th className="px-2 py-2 text-left">리그명</th>
                <th className="px-2 py-2 text-left">리그장</th>
                <th className="px-2 py-2 text-left">상태</th>
                <th className="px-2 py-2 text-left">참가자</th>
                <th className="px-2 py-2 text-left">종류</th>
                <th className="px-2 py-2 text-left">생성일</th>
                <th className="px-2 py-2 text-center">작업</th>
              </tr>
            </thead>
            <tbody>
              {leagueRows.map((league) => {
                const statusBadge =
                  league.status === 'active'
                    ? 'pixel-badge-red'
                    : league.status === 'scheduled'
                      ? 'pixel-badge-gold'
                      : 'pixel-badge-navy';
                const closedLabel = league.forceClosed
                  ? '운영자 강제 중지'
                  : league.closedReason === 'owner'
                    ? '리그장 마감'
                    : league.closedReason === 'auto'
                      ? '종료일 자동 마감'
                      : '마감';
                return (
                  <tr key={league.id} className="border-b-2 border-dashed border-[#D8C79E] align-middle">
                    <td className="px-2 py-2">
                      <div className="font-bold text-navy">{league.name}</div>
                      <div className="font-pixel text-[10px] text-[#6B5A42]">
                        코드 {league.inviteCode} · {league.id}
                      </div>
                    </td>
                    <td className="px-2 py-2">{league.ownerLabel}</td>
                    <td className="px-2 py-2">
                      <span className={`pixel-badge px-badge-glint ${statusBadge}`}>
                        {league.status === 'active'
                          ? '진행 중'
                          : league.status === 'scheduled'
                            ? '예정'
                            : '마감'}
                      </span>
                      {league.status === 'closed' && (
                        <div className="mt-1 font-pixel text-[10px] text-[#5A4A35]">
                          {closedLabel}
                          {league.forceClosed && (
                            <span className="ml-1 pixel-badge pixel-badge-gold px-badge-glint text-[9px]">
                              삭제 가능
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2 font-pixel text-[11px]">
                      사람 <CountUp value={league.humans} /> · 봇 <CountUp value={league.bots} /> (
                      <CountUp value={league.total} />/6)
                    </td>
                    <td className="px-2 py-2">
                      {league.leagueType === 'live' ? '일반' : '타임머신'}
                    </td>
                    <td className="px-2 py-2 font-pixel text-[11px] text-[#5A4A35]">
                      {league.createdAt.slice(0, 10)}
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          className="pixel-btn pixel-btn-red pixel-btn-sm min-h-[36px]"
                          disabled={league.status === 'closed'}
                          title={
                            league.status === 'closed' ? '이미 마감된 리그예요.' : '강제 중지(마감)'
                          }
                          onClick={() => openModal('close', league.id, league.name)}
                        >
                          강제 중지
                        </button>
                        <button
                          type="button"
                          className="pixel-btn pixel-btn-navy pixel-btn-sm min-h-[36px]"
                          disabled={!league.forceClosed}
                          title={
                            league.forceClosed
                              ? '방 삭제'
                              : '강제 중지(마감)된 방만 삭제할 수 있어요.'
                          }
                          onClick={() => openModal('delete', league.id, league.name)}
                        >
                          삭제
                        </button>
                      </div>
                      {!league.forceClosed && league.status !== 'closed' && (
                        <div className="mt-1 text-right font-pixel text-[9px] text-[#7A6A52]">
                          삭제는 강제 중지 후에만 가능
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {leagueRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-sm text-[#5A4A35]">
                    남은 리그가 없어요.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="pixel-panel p-4">
        <div className="mb-2 font-display font-bold text-navy">🧾 최근 개입 기록 (B6)</div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                <th className="px-2 py-1.5 text-left">시각</th>
                <th className="px-2 py-1.5 text-left">조치</th>
                <th className="px-2 py-1.5 text-left">대상</th>
                <th className="px-2 py-1.5 text-left">사유</th>
                <th className="px-2 py-1.5 text-left">상세</th>
                <th className="px-2 py-1.5 text-left">실행자</th>
              </tr>
            </thead>
            <tbody>
              {actionRows.slice(0, 30).map((a) => (
                <tr key={a.id} className="border-b-2 border-dashed border-[#D8C79E]">
                  <td className="px-2 py-1.5 font-pixel text-[11px] text-[#5A4A35]">
                    {a.createdAt.slice(0, 16).replace('T', ' ')}
                  </td>
                  <td className="px-2 py-1.5 font-bold text-navy">{ACTION_LABELS[a.action] ?? a.action}</td>
                  <td className="px-2 py-1.5">{a.targetLabel}</td>
                  <td className="px-2 py-1.5">{a.reason}</td>
                  <td className="px-2 py-1.5 font-pixel text-[10px] text-[#5A4A35]">
                    {a.detail ?? '—'}
                  </td>
                  <td className="px-2 py-1.5">{a.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 font-pixel text-[10px] text-[#6B5A42]">
          개입 기록은 추가만 되고 수정·삭제하지 않습니다(R19). 리그를 삭제해도 기록은 남습니다.
        </div>
      </section>

      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={
          modal?.type === 'close'
            ? `강제 중지 (강제 마감) · ${modal.leagueName}`
            : `방 삭제 · ${modal?.leagueName ?? ''}`
        }
        footer={
          <>
            <button type="button" className="pixel-btn pixel-btn-cream" onClick={() => setModal(null)}>
              취소
            </button>
            <button
              type="button"
              className={`pixel-btn ${modal?.type === 'close' ? 'pixel-btn-red' : 'pixel-btn-navy'}`}
              onClick={confirmModal}
            >
              {modal?.type === 'close' ? '강제 중지 실행' : '삭제 실행'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-[#5A4A35]">
            {modal?.type === 'close'
              ? '상황 제한 없이 운영자 판단으로 강제 중지(마감)합니다. 사유를 입력하지 않으면 실행되지 않아요.'
              : '강제 중지(마감)된 방만 삭제할 수 있어요. 리그·참가자·주문·카드가 함께 지워지고 되돌릴 수 없어요.'}
          </p>
          <textarea
            className="pixel-input min-h-[90px]"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="사유 (필수)"
          />
          {modalError && (
            <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
              {modalError}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
