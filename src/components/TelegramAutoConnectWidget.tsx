import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, Send, Sparkles } from 'lucide-react';
import { Language } from '../i18n';
import {
  TelegramDetectedIdentity,
  TelegramRawUser,
  detectAutomaticTelegramIdentity,
  getConfiguredTelegramBotUsername,
  normalizeTelegramRawUser,
  persistDetectedTelegramIdentity,
} from '../utils/telegramAuth';

interface TelegramAutoConnectWidgetProps {
  lang: Language;
  botUsernameOverride?: string;
  detectedIdentity: TelegramDetectedIdentity | null;
  onDetected: (identity: TelegramDetectedIdentity | null) => void;
  disabled?: boolean;
}

export const TelegramAutoConnectWidget: React.FC<TelegramAutoConnectWidgetProps> = ({
  lang,
  botUsernameOverride,
  detectedIdentity,
  onDetected,
  disabled = false,
}) => {
  const widgetHostRef = useRef<HTMLDivElement | null>(null);
  const [checkingWebApp, setCheckingWebApp] = useState(false);
  const [widgetLoadError, setWidgetLoadError] = useState(false);
  const botUsername = getConfiguredTelegramBotUsername(botUsernameOverride);

  // Automatic WebApp / Hash / Query detection on mount & when Telegram WebApp script finishes loading
  useEffect(() => {
    if (detectedIdentity) return;

    const tryDetect = () => {
      const found = detectAutomaticTelegramIdentity();
      if (found) {
        onDetected(found);
        return true;
      }
      return false;
    };

    if (tryDetect()) return;

    // Poll briefly in case async telegram-web-app.js populates window.Telegram.WebApp right after mount
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (tryDetect() || attempts >= 10) {
        window.clearInterval(timer);
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [detectedIdentity, onDetected]);

  // Mount official Telegram Login Widget when a bot username is configured and user isn't detected yet
  useEffect(() => {
    if (detectedIdentity || !botUsername || !widgetHostRef.current) return;

    const host = widgetHostRef.current;
    host.innerHTML = '';
    setWidgetLoadError(false);

    window.onAlFurqanTelegramAuth = (rawUser: TelegramRawUser) => {
      const normalized = normalizeTelegramRawUser(rawUser, 'widget');
      if (normalized) {
        persistDetectedTelegramIdentity(normalized);
        onDetected(normalized);
      }
    };

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.setAttribute('data-telegram-login', botUsername);
    script.setAttribute('data-size', 'large');
    script.setAttribute('data-radius', '10');
    script.setAttribute('data-request-access', 'write');
    script.setAttribute('data-onauth', 'onAlFurqanTelegramAuth(user)');
    script.onerror = () => setWidgetLoadError(true);

    host.appendChild(script);

    return () => {
      host.innerHTML = '';
    };
  }, [botUsername, detectedIdentity, onDetected]);

  const handleManualRecheck = () => {
    setCheckingWebApp(true);
    const found = detectAutomaticTelegramIdentity();
    if (found) {
      onDetected(found);
    }
    window.setTimeout(() => setCheckingWebApp(false), 350);
  };

  if (detectedIdentity) {
    const sourceBadge =
      detectedIdentity.source === 'webapp'
        ? 'Telegram Mini App'
        : detectedIdentity.source === 'widget' || detectedIdentity.source === 'hash_callback'
          ? 'Telegram OAuth'
          : 'Telegram Verified';

    return (
      <div className="rounded-xl border border-sky-500/45 bg-sky-500/10 px-3.5 py-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {detectedIdentity.photoUrl ? (
              <img
                src={detectedIdentity.photoUrl}
                alt={detectedIdentity.displayHandle}
                className="w-9 h-9 rounded-full object-cover border border-sky-500/60 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-sky-600 text-white flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{detectedIdentity.displayHandle}</span>
              </div>
              <div className="text-[11px] alf-text-secondary truncate">
                {detectedIdentity.fullName} · {sourceBadge}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              persistDetectedTelegramIdentity(null);
              onDetected(null);
            }}
            className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            {lang === 'om' ? 'Jijjiiri' : 'Switch'}
          </button>
        </div>

        <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
          {lang === 'om'
            ? `Maqaan Telegram (${detectedIdentity.displayHandle}) ofumaan mirkanaa'eera — harkaan barreessuun hin barbaachisu.`
            : `Telegram ${detectedIdentity.displayHandle} captured automatically — no manual typing required.`}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-sky-500/35 alf-surface-muted p-3.5 space-y-2.5">
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
          <Send className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold alf-text-primary flex items-center gap-1.5">
            <span>
              {lang === 'om'
                ? 'Telegram @username Ofumaan Galmeessi'
                : 'Automatic Telegram @username Connect'}
            </span>
            <Sparkles className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          </div>
          <p className="text-[11px] alf-text-muted mt-0.5 leading-relaxed">
            {botUsername
              ? lang === 'om'
                ? 'Batoonii Telegram armaan gadii tuquun maqaa Telegram keessan ofumaan galmeessaa (harkaan hin barreessinaa).'
                : 'Tap the Telegram button below or open this link inside Telegram to capture your @username automatically.'
              : lang === 'om'
                ? 'Liinkii kana Telegram keessatti yoo bantan @username keessan ofumaan dubbisa. Browser alaa irra jirtu yoo ta’e, Google ykn WhatsApp’n galmaa’aa.'
                : 'Opening this invite inside Telegram automatically captures your @username. Outside Telegram, continue with Google or WhatsApp below.'}
          </p>
        </div>
      </div>

      {botUsername && (
        <div className="flex flex-col items-center justify-center py-1 gap-2">
          <div ref={widgetHostRef} className="min-h-[40px] flex items-center justify-center" />
          {widgetLoadError && (
            <a
              href={`https://t.me/${botUsername}?start=register`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {lang === 'om'
                  ? `Telegram (@${botUsername}) Bani`
                  : `Open in Telegram (@${botUsername})`}
              </span>
            </a>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          disabled={disabled || checkingWebApp}
          onClick={handleManualRecheck}
          className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3 py-1.5 text-[11px] font-semibold alf-text-primary hover:opacity-85 transition-colors whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${checkingWebApp ? 'animate-spin' : ''}`} />
          <span>
            {lang === 'om'
              ? 'Telegram irraa Ofumaan Dubbisi'
              : 'Auto-Detect Telegram Account'}
          </span>
        </button>

        {botUsername && (
          <a
            href={`https://t.me/${botUsername}?start=register`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline whitespace-nowrap"
          >
            @{botUsername} →
          </a>
        )}
      </div>
    </div>
  );
};
