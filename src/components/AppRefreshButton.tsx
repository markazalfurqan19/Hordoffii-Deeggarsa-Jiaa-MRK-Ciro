import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface AppRefreshButtonProps {
  label: string;
  refreshingLabel?: string;
  title?: string;
  variant?: 'header' | 'header-dark' | 'sidebar';
  onBeforeReload?: () => void | Promise<void>;
  className?: string;
}

export async function performAppRefresh(onBeforeReload?: () => void | Promise<void>): Promise<void> {
  try {
    if (onBeforeReload) {
      await Promise.race([
        Promise.resolve(onBeforeReload()),
        new Promise<void>((resolve) => setTimeout(resolve, 400)),
      ]);
    }
  } catch {
    // Never block refresh if optional callback fails
  }

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registrations = await Promise.race([
        navigator.serviceWorker.getRegistrations(),
        new Promise<readonly ServiceWorkerRegistration[]>((resolve) =>
          setTimeout(() => resolve([]), 350)
        ),
      ]);
      if (import.meta.env.DEV) {
        await Promise.race([
          Promise.all(registrations.map((reg) => reg.unregister().catch(() => false))),
          new Promise<void>((resolve) => setTimeout(resolve, 400)),
        ]);
        if (typeof caches !== 'undefined') {
          const keys = await caches.keys().catch(() => [] as string[]);
          await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
        }
      } else {
        await Promise.race([
          Promise.all(registrations.map((reg) => reg.update().catch(() => undefined))),
          new Promise<void>((resolve) => setTimeout(resolve, 400)),
        ]);
      }
    }
  } catch {
    // Ignore SW errors when offline or unsupported
  }

  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export const AppRefreshButton: React.FC<AppRefreshButtonProps> = ({
  label,
  refreshingLabel,
  title,
  variant = 'header',
  onBeforeReload,
  className = '',
}) => {
  const [refreshing, setRefreshing] = useState(false);

  const handleClick = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await performAppRefresh(onBeforeReload);
  };

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={refreshing}
        title={title || label}
        aria-label={refreshing ? refreshingLabel || label : label}
        className={`w-full inline-flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg border border-white/25 alf-sidebar-surface text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-70 transition-colors cursor-pointer whitespace-nowrap ${className}`}
      >
        <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
        <span>{refreshing ? refreshingLabel || label : label}</span>
      </button>
    );
  }

  if (variant === 'header-dark') {
    return (
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={refreshing}
        title={title || label}
        aria-label={refreshing ? refreshingLabel || label : label}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-70 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`}
      >
        <RefreshCw className={`w-3.5 h-3.5 text-amber-300 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
        <span className="hidden sm:inline">{refreshing ? refreshingLabel || label : label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={refreshing}
      title={title || label}
      aria-label={refreshing ? refreshingLabel || label : label}
      className={`inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface-muted px-2.5 py-1.5 text-xs font-semibold alf-text-primary hover:opacity-85 disabled:opacity-70 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`}
    >
      <RefreshCw className={`w-3.5 h-3.5 alf-text-brand shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
      <span className="hidden sm:inline">{refreshing ? refreshingLabel || label : label}</span>
    </button>
  );
};
