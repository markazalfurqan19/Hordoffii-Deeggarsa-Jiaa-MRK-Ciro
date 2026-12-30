import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  HardDriveUpload,
  Mail,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { CenterSetting, Contribution, Member, formatEthiopianDate } from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { connectGoogleWorkspace } from '../firebase';
import {
  createAlFurqaanSpreadsheet,
  deleteDriveFile,
  DriveFileItem,
  listDriveFiles,
  listRecentAlFurqaanSentEmails,
  SentReceiptSummary,
  uploadBackupToDrive,
} from '../utils/workspaceApi';
import { WorkspaceAutoSyncState } from '../hooks/useWorkspaceAutoSync';
import { GoogleSignInButton } from './GoogleSignInButton';
import { WorkspaceConfirmModal } from './WorkspaceConfirmModal';

interface GoogleWorkspacePanelProps {
  members: Member[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  ethiopianYear: number;
  workspaceSync: WorkspaceAutoSyncState;
  lang: Language;
}

type PendingWorkspaceAction =
  | { type: 'enable_auto_sync'; targetSheetId?: string; targetSheetTitle: string }
  | { type: 'create_sheet' }
  | { type: 'sync_sheet'; spreadsheetId: string; title: string }
  | { type: 'upload_backup' }
  | { type: 'delete_drive_file'; file: DriveFileItem };

export const GoogleWorkspacePanel: React.FC<GoogleWorkspacePanelProps> = ({
  members,
  contributions,
  centerSettings,
  ethiopianYear,
  workspaceSync,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const {
    accessToken,
    linkedSheetId,
    autoSyncEnabled,
    sessionAuthorized,
    syncing,
    lastSyncedAt,
    lastSheetResult,
    error: autoSyncError,
    selectSheetId,
    authorizeAndSyncNow,
    pauseAutoSync,
    clearError,
  } = workspaceSync;

  const [connecting, setConnecting] = useState(false);
  const [driveSheets, setDriveSheets] = useState<DriveFileItem[]>([]);
  const [driveBackups, setDriveBackups] = useState<DriveFileItem[]>([]);
  const [sentEmails, setSentEmails] = useState<SentReceiptSummary[]>([]);

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingWorkspaceAction | null>(null);
  const promptedAutoSyncRef = useRef(false);

  const refreshDriveSheets = useCallback(
    async (token: string): Promise<DriveFileItem[]> => {
      const files = await listDriveFiles(token, {
        mimeType: 'application/vnd.google-apps.spreadsheet',
        pageSize: 20,
      });
      setDriveSheets(files);
      return files;
    },
    []
  );

  const refreshDriveBackups = useCallback(async (token: string) => {
    const files = await listDriveFiles(token, {
      nameContains: 'Al-Furqaan',
      pageSize: 15,
    });
    setDriveBackups(files);
  }, []);

  const refreshSentEmails = useCallback(async (token: string) => {
    const emails = await listRecentAlFurqaanSentEmails(token, 6);
    setSentEmails(emails);
  }, []);

  const loadWorkspaceOverview = useCallback(
    async (token: string) => {
      setBusy(true);
      setError(null);
      try {
        const [sheets] = await Promise.all([
          refreshDriveSheets(token),
          refreshDriveBackups(token),
          refreshSentEmails(token),
        ]);

        let resolvedId = linkedSheetId;
        if (!resolvedId) {
          const defaultSheet =
            sheets.find((s) => s.name.toLowerCase().includes('al-furqaan')) || sheets[0];
          if (defaultSheet) {
            resolvedId = defaultSheet.id;
            selectSheetId(defaultSheet.id);
          }
        }

        if (autoSyncEnabled && !sessionAuthorized && !promptedAutoSyncRef.current) {
          promptedAutoSyncRef.current = true;
          const resolvedTitle =
            sheets.find((s) => s.id === resolvedId)?.name ||
            `${centerSettings.centerName || 'Al-Furqaan'} Ledger (${ethiopianYear} E.C.)`;
          setPendingAction({
            type: 'enable_auto_sync',
            targetSheetId: resolvedId || undefined,
            targetSheetTitle: resolvedTitle,
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load Google Workspace data');
      } finally {
        setBusy(false);
      }
    },
    [
      refreshDriveSheets,
      refreshDriveBackups,
      refreshSentEmails,
      linkedSheetId,
      selectSheetId,
      autoSyncEnabled,
      sessionAuthorized,
      centerSettings.centerName,
      ethiopianYear,
    ]
  );

  useEffect(() => {
    if (accessToken) {
      void loadWorkspaceOverview(accessToken);
    } else {
      promptedAutoSyncRef.current = false;
    }
  }, [accessToken, loadWorkspaceOverview]);

  // Refresh Drive listing after background auto-sync completes
  useEffect(() => {
    if (accessToken && lastSyncedAt) {
      void Promise.all([refreshDriveSheets(accessToken), refreshDriveBackups(accessToken)]).catch(
        () => {}
      );
    }
  }, [accessToken, lastSyncedAt, refreshDriveSheets, refreshDriveBackups]);

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    clearError();
    try {
      await connectGoogleWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.popupError);
    } finally {
      setConnecting(false);
    }
  };

  const executePendingAction = async () => {
    if (!accessToken || !pendingAction) return;
    setBusy(true);
    setError(null);
    clearError();
    setStatusMessage(null);
    try {
      if (pendingAction.type === 'enable_auto_sync') {
        await authorizeAndSyncNow(pendingAction.targetSheetId);
        await Promise.all([refreshDriveSheets(accessToken), refreshDriveBackups(accessToken)]);
        setStatusMessage(t.workspace.autoSyncActive);
      } else if (pendingAction.type === 'create_sheet') {
        const title = `${centerSettings.centerName || 'Al-Furqaan'} Ledger (${ethiopianYear} E.C.)`;
        const created = await createAlFurqaanSpreadsheet(accessToken, title);
        await authorizeAndSyncNow(created.spreadsheetId);
        await Promise.all([refreshDriveSheets(accessToken), refreshDriveBackups(accessToken)]);
        setStatusMessage(
          `${title}: ${contributions.length} contributions & ${members.length} members synced (Auto-Sync active).`
        );
      } else if (pendingAction.type === 'sync_sheet') {
        await authorizeAndSyncNow(pendingAction.spreadsheetId);
        await Promise.all([refreshDriveSheets(accessToken), refreshDriveBackups(accessToken)]);
        setStatusMessage(
          `${pendingAction.title}: ${contributions.length} contributions & ${members.length} members synced (Auto-Sync active).`
        );
      } else if (pendingAction.type === 'upload_backup') {
        const uploaded = await uploadBackupToDrive(accessToken, {
          members,
          contributions,
          centerSettings,
        });
        await refreshDriveBackups(accessToken);
        setStatusMessage(`Drive backup saved: ${uploaded.name}`);
      } else if (pendingAction.type === 'delete_drive_file') {
        await deleteDriveFile(accessToken, pendingAction.file.id);
        await refreshDriveBackups(accessToken);
        setStatusMessage(`Deleted from Google Drive: ${pendingAction.file.name}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Workspace action failed');
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  };

  const handleCancelPendingAction = () => {
    if (pendingAction?.type === 'enable_auto_sync' && !sessionAuthorized) {
      pauseAutoSync();
    }
    setPendingAction(null);
  };

  const selectedSheetTitle =
    driveSheets.find((f) => f.id === linkedSheetId)?.name ||
    linkedSheetId ||
    `${centerSettings.centerName || 'Al-Furqaan'} Ledger (${ethiopianYear} E.C.)`;

  const modalConfig = (() => {
    if (!pendingAction) return null;
    if (pendingAction.type === 'enable_auto_sync') {
      return {
        description: t.workspace.autoSyncConfirmDesc,
        details: [
          `Google Sheet: ${pendingAction.targetSheetTitle}`,
          `Drive Backup: Al-Furqaan Backups / Al-Furqaan-AutoBackup.json`,
          `${members.length} members · ${contributions.length} contributions`,
        ],
        destructive: false,
      };
    }
    if (pendingAction.type === 'create_sheet') {
      return {
        description: t.workspace.confirmCreateSheetDesc,
        details: [
          `Tabs: Contributions, Members, MonthlySummary`,
          `${members.length} members · ${contributions.length} contributions`,
        ],
        destructive: false,
      };
    }
    if (pendingAction.type === 'sync_sheet') {
      return {
        description: t.workspace.confirmSyncDesc,
        details: [
          pendingAction.title,
          `Tabs overwritten: Contributions, Members, MonthlySummary`,
          `${members.length} members · ${contributions.length} contributions`,
        ],
        destructive: false,
      };
    }
    if (pendingAction.type === 'upload_backup') {
      return {
        description: t.workspace.confirmDriveUploadDesc,
        details: [
          `Al-Furqaan-Backup-${new Date().toISOString().slice(0, 10)}.json`,
          `${members.length} members · ${contributions.length} contributions`,
        ],
        destructive: false,
      };
    }
    return {
      description: t.workspace.confirmDriveDeleteDesc,
      details: [pendingAction.file.name],
      destructive: true,
    };
  })();

  const activeError = error || autoSyncError;

  return (
    <section className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t.workspace.title}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t.workspace.subtitle}
          </p>
        </div>

        {accessToken ? (
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t.workspace.connectedStatus}</span>
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadWorkspaceOverview(accessToken)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>{t.workspace.refreshFilesBtn}</span>
            </button>
          </div>
        ) : (
          <GoogleSignInButton
            label={t.workspace.connectBtn}
            loading={connecting}
            onClick={() => void handleConnect()}
          />
        )}
      </div>

      <div className="p-5 space-y-5">
        {activeError && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {activeError}
          </div>
        )}

        {statusMessage && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
            <span>{statusMessage}</span>
            {lastSheetResult && (
              <a
                href={lastSheetResult.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline shrink-0"
              >
                <span>{t.workspace.openSheetLink}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}

        {accessToken && (
          <div
            className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
              sessionAuthorized
                ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20'
                : 'border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20'
            }`}
          >
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    syncing
                      ? 'animate-spin text-emerald-600'
                      : sessionAuthorized
                      ? 'text-emerald-600'
                      : 'text-amber-600'
                  }`}
                />
                <span>
                  {syncing
                    ? t.workspace.autoSyncSyncing
                    : sessionAuthorized
                    ? t.workspace.autoSyncActive
                    : t.workspace.autoSyncPaused}
                </span>
              </div>
              {lastSyncedAt && (
                <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                  {t.workspace.lastSynced}: {lastSyncedAt}
                </div>
              )}
            </div>

            {sessionAuthorized ? (
              <button
                type="button"
                onClick={pauseAutoSync}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] shrink-0"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>{t.workspace.pauseAutoSyncBtn}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || syncing}
                onClick={() =>
                  setPendingAction({
                    type: 'enable_auto_sync',
                    targetSheetId: linkedSheetId || undefined,
                    targetSheetTitle: selectedSheetTitle,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-emerald-600 dark:hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{t.workspace.enableAutoSyncBtn}</span>
              </button>
            )}
          </div>
        )}

        {!accessToken ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/50 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {t.workspace.reconnectHint}
            </p>
            <GoogleSignInButton
              label={t.workspace.connectBtn}
              loading={connecting}
              onClick={() => void handleConnect()}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* 1. Google Sheets Live Sync */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/60 dark:bg-[#0B1120]/50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>{t.workspace.sheetsTitle}</span>
              </div>

              <select
                aria-label={t.workspace.loadDriveSheets}
                value={linkedSheetId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (!nextId) {
                    selectSheetId('');
                    return;
                  }
                  const nextTitle = driveSheets.find((f) => f.id === nextId)?.name || nextId;
                  setPendingAction({
                    type: 'sync_sheet',
                    spreadsheetId: nextId,
                    title: nextTitle,
                  });
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                <option value="">{t.workspace.selectSheetPlaceholder}</option>
                {driveSheets.map((sheet) => (
                  <option key={sheet.id} value={sheet.id}>
                    {sheet.name}
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!linkedSheetId || busy || syncing}
                  onClick={() =>
                    setPendingAction({
                      type: 'sync_sheet',
                      spreadsheetId: linkedSheetId,
                      title: selectedSheetTitle,
                    })
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{t.workspace.syncNowBtn}</span>
                </button>
                <button
                  type="button"
                  disabled={busy || syncing}
                  onClick={() => setPendingAction({ type: 'create_sheet' })}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] disabled:opacity-50 whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{t.workspace.createSheetBtn}</span>
                </button>
              </div>

              {linkedSheetId && (
                <a
                  href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(linkedSheetId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:underline"
                >
                  <span>{t.workspace.openSheetLink}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {/* 2. Google Drive Backups */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/60 dark:bg-[#0B1120]/50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                  <FolderOpen className="w-4 h-4 text-[#1E3A8A] dark:text-blue-400" />
                  <span>{t.workspace.driveTitle}</span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingAction({ type: 'upload_backup' })}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <HardDriveUpload className="w-3 h-3" />
                  <span>{t.workspace.uploadBackupBtn}</span>
                </button>
              </div>

              {driveBackups.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 py-3">
                  {t.workspace.noDriveBackups}
                </p>
              ) : (
                <ul className="divide-y divide-slate-200/70 dark:divide-[#1E293B] max-h-40 overflow-y-auto">
                  {driveBackups.map((file) => (
                    <li
                      key={file.id}
                      className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {file.name}
                        </div>
                        {file.modifiedTime && (
                          <div className="text-[10px] font-mono-tabular text-slate-500">
                            {formatEthiopianDate(file.modifiedTime, { includeTime: true })}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {file.webViewLink && (
                          <a
                            href={file.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={t.workspace.openInDrive}
                            className="p-1 rounded text-[#1E3A8A] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-[#1E293B]"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPendingAction({ type: 'delete_drive_file', file })}
                          title={t.actions.delete}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* 3. Gmail Sent Receipts Log */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/60 dark:bg-[#0B1120]/50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                  <Mail className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span>{t.workspace.recentSentEmails}</span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void refreshSentEmails(accessToken)}
                  className="text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:underline"
                >
                  {t.workspace.refreshSentBtn}
                </button>
              </div>

              {sentEmails.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 py-3">
                  {t.workspace.noSentEmails}
                </p>
              ) : (
                <ul className="divide-y divide-slate-200/70 dark:divide-[#1E293B] max-h-40 overflow-y-auto">
                  {sentEmails.map((em) => (
                    <li key={em.id} className="py-1.5 text-[11px] space-y-0.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {em.subject}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">{em.to}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      <WorkspaceConfirmModal
        isOpen={Boolean(pendingAction && modalConfig)}
        title={t.workspace.confirmTitle}
        description={modalConfig?.description || ''}
        details={modalConfig?.details}
        confirmLabel={t.workspace.confirmBtn}
        cancelLabel={t.actions.cancel}
        destructive={Boolean(modalConfig?.destructive)}
        loading={busy}
        onConfirm={() => void executePendingAction()}
        onCancel={handleCancelPendingAction}
      />
    </section>
  );
};
