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
      ? 'h-12 w-12 text-sm'
      : size === 'sm'
        ? 'h-8 w-8 text-[11px]'
        : 'h-10 w-10 text-xs';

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
        className={`${dims} shrink-0 rounded-lg border border-[#DCE6E1] bg-white object-contain p-1 dark:border-[#21372F]`}
      />
    );
  }

  return (
    <div
      className={`${dims} flex shrink-0 items-center justify-center rounded-lg font-semibold tracking-tight text-white`}
      style={{ backgroundColor: colorHex || '#007A4D' }}
      aria-label={`${name} emblem`}
    >
      {abbreviation.slice(0, 4)}
    </div>
  );
};

interface StatusLabelProps {
  status: ReportingStatus | 'not_applicable';
  verificationLabel?: 'Verified' | 'Provisional' | null;
}

export const StatusLabel: React.FC<StatusLabelProps> = ({ status, verificationLabel }) => {
  const config: Record<
    ReportingStatus | 'not_applicable',
    { label: string; icon: React.ReactNode; cls: string }
  > = {
    not_started: {
      label: 'Awaiting results',
      icon: <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#4C635B]',
    },
    partial: {
      label: 'Partial results',
      icon: <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-amber-700',
    },
    complete: {
      label: 'Complete',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#007A4D]',
    },
    disputed: {
      label: 'Disputed',
      icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-red-700',
    },
    officially_declared: {
      label: 'Officially declared (INEC)',
      icon: <Award className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#064E3B]',
    },
    not_applicable: {
      label: 'Not in this race',
      icon: <MinusCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      cls: 'text-[#627870]',
    },
  };

  const item = config[status];

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium">
      <span className={`inline-flex items-center gap-1 ${item.cls}`}>
        {item.icon}
        <span>{item.label}</span>
      </span>
      {verificationLabel && status !== 'not_started' && status !== 'not_applicable' && status !== 'officially_declared' && (
        <>
          <span aria-hidden="true" className="text-[#9CB2A8]">·</span>
          <span
            className={`inline-flex items-center gap-1 ${
              verificationLabel === 'Verified'
                ? 'text-[#064E3B] dark:text-[#34D399]'
                : 'text-[#4C635B] dark:text-[#9CB2A8]'
            }`}
          >
            {verificationLabel === 'Verified' && <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            <span>{verificationLabel === 'Verified' ? 'Verified (Monitoring)' : 'Provisional (Monitoring)'}</span>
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 backdrop-blur-xs sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#DCE6E1] bg-white p-6 shadow-xl dark:border-[#21372F] dark:bg-[#12201B]">
        <div className="flex items-start justify-between gap-4">
          <h2 id="confirm-dialog-title" className="text-lg font-semibold text-[#11211C] dark:text-[#F0F5F2]">
            {title}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-xl text-[#4C635B] hover:bg-[#F6F8F7] dark:text-[#9CB2A8] dark:hover:bg-[#1B332A]"
            aria-label="Close confirmation dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#4C635B] dark:text-[#9CB2A8]">{description}</p>
        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-[#DCE6E1] px-4 py-2.5 text-sm font-medium text-[#11211C] hover:bg-[#F6F8F7] dark:border-[#21372F] dark:text-[#F0F5F2] dark:hover:bg-[#1B332A]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-medium text-white transition-colors disabled:opacity-60 ${
              tone === 'danger'
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#007A4D] hover:bg-[#064E3B]'
            }`}
          >
            {busy ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
