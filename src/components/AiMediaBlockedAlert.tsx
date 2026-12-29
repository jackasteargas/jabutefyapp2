import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/api';

export interface AiBlockedInfo {
  scanId: number | null;
  confidence?: number;
  summary?: string;
  message?: string;
}

interface AiMediaBlockedAlertProps {
  info: AiBlockedInfo;
  onDismiss?: () => void;
}

export function AiMediaBlockedAlert({ info, onDismiss }: AiMediaBlockedAlertProps) {
  const [note, setNote] = useState('');
  const [showNote, setShowNote] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [appealed, setAppealed] = useState(false);
  const [appealError, setAppealError] = useState('');

  const handleAppeal = async () => {
    if (!info.scanId) return;
    setSubmitting(true);
    setAppealError('');
    try {
      await apiFetch('/api/media/appeals', {
        method: 'POST',
        body: JSON.stringify({ scanId: info.scanId, note }),
      });
      setAppealed(true);
    } catch (err: any) {
      setAppealError(err?.message || 'Could not submit appeal. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#E41E3F]" />
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="font-bold">
              {info.message || 'Blocked: suspected AI-generated media'}
            </p>
            <p className="mt-0.5 text-xs opacity-90">
              {info.summary ||
                'This upload did not pass our automated authenticity check and was removed before going public.'}
              {typeof info.confidence === 'number' ? ` (Confidence: ${info.confidence}%)` : ''}
            </p>
          </div>

          {appealed ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Appeal sent — a moderator will review your request.
            </div>
          ) : info.scanId ? (
            <div className="space-y-2">
              {showNote && (
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="Optional: explain where this photo/video came from..."
                  className="w-full rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs text-[#050505] outline-none focus:border-[#0866FF] dark:border-red-900/60 dark:bg-[#242526] dark:text-[#E4E6EB]"
                />
              )}
              {appealError && (
                <p className="flex items-center gap-1 text-xs font-medium text-[#E41E3F]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {appealError}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (!showNote) setShowNote(true);
                    else void handleAppeal();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#E41E3F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#c81835] disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {showNote ? 'Submit Appeal' : 'Request Review'}
                </button>
                {onDismiss && (
                  <button
                    type="button"
                    onClick={onDismiss}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-semibold hover:bg-red-100 dark:hover:bg-red-900/40"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

