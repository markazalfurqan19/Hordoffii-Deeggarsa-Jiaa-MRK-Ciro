import React, { useEffect, useState } from 'react';
import { CheckCircle2, Mail, Send, X } from 'lucide-react';
import { CenterSetting, Contribution, formatETB } from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { connectGoogleWorkspace, subscribeWorkspaceToken } from '../firebase';
import { sendGmailMessage } from '../utils/workspaceApi';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GmailReceiptModalProps {
  contribution: Contribution | null;
  defaultRecipientEmail?: string;
  centerSettings: CenterSetting;
  lang: Language;
  onClose: () => void;
}

export const GmailReceiptModal: React.FC<GmailReceiptModalProps> = ({
  contribution,
  defaultRecipientEmail = '',
  centerSettings,
  lang,
  onClose,
}) => {
  const t = TRANSLATIONS[lang];
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [toEmail, setToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentSuccess, setSentSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return subscribeWorkspaceToken(setAccessToken);
  }, []);

  useEffect(() => {
    if (!contribution) return;
    const centerName = centerSettings.centerName || t.centerDefaultName;
    const period = `${contribution.ethiopianMonth} ${contribution.ethiopianYear} E.C.`;
    const methodLabel =
      t.paymentMethods[contribution.paymentMethod] || contribution.paymentMethod;
    const statusLabel = t.status[contribution.status] || contribution.status;

    setToEmail(defaultRecipientEmail);
    setSubject(`${centerName} - ${t.labels.receiptNo}: ${contribution.receiptNumber} (${period})`);
    setBodyText(
      [
        `Assalaamu Alaikum ${contribution.memberName},`,
        '',
        `${centerName}`,
        `Nagahee Buusii Dijitaalaa / Official Contribution Receipt`,
        `--------------------------------------------------`,
        `${t.labels.receiptNo}: ${contribution.receiptNumber}`,
        `${t.labels.memberCode}: ${contribution.memberId}`,
        `${t.labels.ethiopianMonth}: ${period}`,
        `${t.labels.amountETB}: ${formatETB(contribution.amountETB)}`,
        `${t.labels.paymentMethod}: ${methodLabel}`,
        `${t.labels.statusLabel}: ${statusLabel}`,
        contribution.notes ? `${t.labels.notes}: ${contribution.notes}` : '',
        '',
        centerSettings.bankAccountDetails
          ? `${t.labels.bankDetails}: ${centerSettings.bankAccountDetails}`
          : '',
        centerSettings.phone || centerSettings.email
          ? `Contact: ${[centerSettings.phone, centerSettings.email].filter(Boolean).join(' | ')}`
          : '',
        '',
        'Jazaakumullaahu Khayran!',
      ]
        .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
        .join('\n')
    );
    setConfirmStep(false);
    setSentSuccess(false);
    setError(null);
  }, [contribution, defaultRecipientEmail, centerSettings, t]);

  if (!contribution) return null;

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      await connectGoogleWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.popupError);
    } finally {
      setConnecting(false);
    }
  };

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!toEmail.trim() || !toEmail.includes('@')) {
      setError(lang === 'om' ? 'Imeelii sirrii galchaa.' : 'Please enter a valid recipient email.');
      return;
    }
    setError(null);
    setConfirmStep(true);
  };

  const handleConfirmSend = async () => {
    if (!accessToken) return;
    setSending(true);
    setError(null);
    try {
      await sendGmailMessage(accessToken, {
        to: toEmail.trim(),
        subject: subject.trim(),
        bodyText,
      });
      setSentSuccess(true);
      setConfirmStep(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send email via Gmail');
      setConfirmStep(false);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/65 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Mail className="w-4 h-4 text-[#1E3A8A] dark:text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {t.workspace.gmailTitle} · {contribution.receiptNumber}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {sentSuccess ? (
            <div className="py-6 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {t.workspace.emailSentSuccess}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {toEmail}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="mt-2 px-4 py-2 rounded-lg bg-[#0B1F3A] dark:bg-blue-700 text-xs font-semibold text-white"
              >
                {t.labels.closePanel}
              </button>
            </div>
          ) : !accessToken ? (
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] p-5 text-center space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {t.workspace.reconnectHint}
              </p>
              <GoogleSignInButton
                label={t.workspace.connectBtn}
                loading={connecting}
                onClick={() => void handleConnect()}
              />
            </div>
          ) : confirmStep ? (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-2">
                <div className="font-bold text-amber-900 dark:text-amber-200">
                  {t.workspace.confirmTitle}
                </div>
                <p className="text-amber-800 dark:text-amber-300">
                  {t.workspace.confirmGmailDesc}
                </p>
                <div className="pt-1 space-y-1 font-mono-tabular text-[11px] text-slate-800 dark:text-slate-200">
                  <div>
                    <strong>To:</strong> {toEmail}
                  </div>
                  <div>
                    <strong>Subject:</strong> {subject}
                  </div>
                  <div>
                    <strong>Amount:</strong> {formatETB(contribution.amountETB)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setConfirmStep(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-[#1E293B] text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {t.actions.cancel}
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleConfirmSend()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 text-xs font-semibold text-white disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sending ? '...' : t.workspace.confirmSendBtn}</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleReview} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t.workspace.recipientEmail} *
                </label>
                <input
                  type="email"
                  required
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="member@gmail.com"
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t.workspace.emailSubject} *
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t.workspace.emailMessage} *
                </label>
                <textarea
                  rows={8}
                  required
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-[#1E293B] text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {t.actions.cancel}
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 text-xs font-semibold text-white"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{t.workspace.reviewSendBtn}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
