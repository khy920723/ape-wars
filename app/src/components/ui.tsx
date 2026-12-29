'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-md',
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  maxWidth?: string;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="modal-overlay fixed inset-0 z-[80] flex items-center justify-center bg-[#0d1322]/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div className={`modal-panel pixel-panel w-full ${maxWidth} max-h-[88vh] overflow-y-auto scrollbar-pixel p-4 sm:p-5`}>
        {title && (
          <div className="mb-3 flex items-start justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-navy">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="close"
              className="pixel-btn pixel-btn-cream pixel-btn-sm min-h-[36px] min-w-[36px] px-2 py-0"
            >
              ✕
            </button>
          </div>
        )}
        <div>{children}</div>
        {footer && <div className="mt-4 flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

interface ToastContextValue {
  showToast: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setMessage(msg);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setMessage(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {message && (
        <div
          className="pointer-events-none fixed bottom-20 left-1/2 z-[95] w-max max-w-[92vw] -translate-x-1/2 border-[3px] border-gold bg-navy px-4 py-2 text-center text-sm font-bold text-cream shadow-[0_4px_0_0_#0d1322]"
          role="status"
        >
          {message}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[34px] w-[62px] shrink-0 items-center border-[3px] border-[#3A2C18] px-[3px] transition-colors disabled:opacity-40 ${
        checked ? 'bg-[#2E7D32]' : 'bg-[#B99A5B]'
      }`}
    >
      <span
        className={`inline-block h-[24px] w-[24px] border-2 border-[#3A2C18] bg-cream shadow-[2px_2px_0_0_rgba(0,0,0,0.3)] transition-transform ${
          checked ? 'translate-x-[28px]' : 'translate-x-0'
        }`}
      />
      <span
        className={`pointer-events-none absolute inset-0 flex items-center px-1 text-[9px] font-bold text-cream ${
          checked ? 'justify-start pl-[5px]' : 'justify-end pr-[5px]'
        }`}
      >
        {checked ? 'ON' : 'OFF'}
      </span>
    </button>
  );
}
