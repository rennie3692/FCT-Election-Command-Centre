import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  MinusCircle,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ReportingStatus } from '../types/election';

interface PartyLogoProps {
  abbreviation: string;
  name: string;
  logoUrl: string | null;
  colorHex: string;
  size?: 'sm' | 'md' | 'lg';
}

export const PartyLogo: React.FC<PartyLogoProps> = ({
  abbreviation,
  name,
  logoUrl,
  colorHex,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === 'lg'
      ? 'h-10 w-10 text-xs'
      : size === 'sm'
        ? 'h-7 w-7 text-[10px]'
        : 'h-8 w-8 text-[11px]';

  const safeUrl =
    logoUrl && (logoUrl.startsWith('https://') || logoUrl.startsWith('/')) && !imgFailed
      ? logoUrl
      : null;

  if (safeUrl) {
    return (
      <img
        src={safeUrl}
        alt={`${name} (${abbreviation}) logo`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dims} shrink-0 rounded-lg border border-[#DEE7E2] bg-white object-contain p-0.5`}
      />
    );
  }

  return (
    <div
      className={`${dims} flex shrink-0 items-center justify-center rounded-lg font-semibold tracking-tight text-white`}
      style={{ backgroundColor: colorHex || '#075B43' }}
      aria-label={`${name} emblem`}
    >
      {abbreviation.slice(0, 4)}
    </div>
  );
};

interface StatusLabelProps {
  status: ReportingStatus | 'not_applicable';
  verificationLabel?: 'Verified' | 'Provisional' | null;
  compact?: boolean;
}

export const StatusLabel: React.FC<StatusLabelProps> = ({
  status,
  verificationLabel,
  compact = false,
}) => {
  const config: Record<
    ReportingStatus | 'not_applicable',
    { label: string; icon: React.ReactNode; cls: string }
  > = {
    not_started: {
      label: 'Not started',
      icon: <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#64766D]',
    },
    partial: {
      label: 'Partial',
      icon: <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#D97706]',
    },
    complete: {
      label: 'Complete',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#16845B]',
    },
    disputed: {
      label: 'Disputed',
      icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#DC2626]',
    },
    officially_declared: {
      label: 'Officially declared',
      icon: <Award className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#075B43]',
    },
    not_applicable: {
      label: 'Not applicable',
      icon: <MinusCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#64766D]',
    },
  };

  const item = config[status];

  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium">
      <span className={`inline-flex items-center gap-1 ${item.cls}`}>
        {item.icon}
        <span>{item.label}</span>
      </span>
      {!compact &&
        verificationLabel &&
        status !== 'not_started' &&
        status !== 'not_applicable' &&
        status !== 'officially_declared' && (
          <>
            <span aria-hidden="true" className="text-[#B3C3BB]">·</span>
            <span
              className={`inline-flex items-center gap-1 ${
                verificationLabel === 'Verified' ? 'text-[#075B43]' : 'text-[#64766D]'
              }`}
            >
              {verificationLabel === 'Verified' && (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{verificationLabel}</span>
            </span>
          </>
        )}
    </span>
  );
};

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, busy, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#DEE7E2] bg-white p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="confirm-dialog-title" className="text-base font-semibold text-[#14251F]">
            {title}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="flex min-h-[36px] min-w-[36px] -mr-1.5 -mt-1.5 items-center justify-center rounded-lg text-[#64766D] hover:bg-[#F6F8F7]"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#64766D]">{description}</p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[40px] rounded-lg border border-[#DEE7E2] px-4 text-sm font-medium text-[#14251F] hover:bg-[#F6F8F7]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`min-h-[40px] rounded-lg px-4 text-sm font-medium text-white transition-colors disabled:opacity-60 ${
              tone === 'danger' ? 'bg-[#DC2626] hover:bg-red-700' : 'bg-[#075B43] hover:bg-[#054432]'
            }`}
          >
            {busy ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
