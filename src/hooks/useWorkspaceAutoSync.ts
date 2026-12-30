import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CenterSetting,
  Contribution,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  formatEthiopianDate,
} from '../types';
import { subscribeWorkspaceToken } from '../firebase';
import {
  DriveFileItem,
  SheetSyncResult,
  WorkspaceAuthExpiredError,
  createAlFurqaanSpreadsheet,
  listDriveFiles,
  syncToGoogleSheet,
  upsertAutoBackupToDrive,
} from '../utils/workspaceApi';

export const LINKED_SHEET_STORAGE_KEY = 'alfurqaan_linked_sheet_id';
export const AUTO_SYNC_PREF_KEY = 'alfurqaan_workspace_autosync';

export interface WorkspaceAutoSyncState {
  accessToken: string | null;
  linkedSheetId: string;
  autoSyncEnabled: boolean;
  sessionAuthorized: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  lastSheetResult: SheetSyncResult | null;
  lastBackupFile: DriveFileItem | null;
  error: string | null;
  selectSheetId: (sheetId: string) => void;
  setAutoSyncEnabled: (enabled: boolean) => void;
  authorizeAndSyncNow: (overrideSheetId?: string) => Promise<void>;
  pauseAutoSync: () => void;
  clearError: () => void;
}

export function useWorkspaceAutoSync(params: {
  members: Member[];
  pledges?: MonthlyPledge[];
  pledgeHistory?: PledgeHistoryEntry[];
  obligations?: MonthlyObligation[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  ethiopianYear: number;
  dataLoading: boolean;
}): WorkspaceAutoSyncState {
  const {
    members,
    pledges = [],
    pledgeHistory = [],
    obligations = [],
    contributions,
    centerSettings,
    ethiopianYear,
    dataLoading,
  } = params;

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [linkedSheetId, setLinkedSheetId] = useState<string>(
    () => localStorage.getItem(LINKED_SHEET_STORAGE_KEY) || ''
  );
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState<boolean>(() => {
    const saved = localStorage.getItem(AUTO_SYNC_PREF_KEY);
    return saved === null ? true : saved === 'true';
  });
  // Session-level explicit user confirmation required before any automated Sheet/Drive mutations
  const [sessionAuthorized, setSessionAuthorized] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSheetResult, setLastSheetResult] = useState<SheetSyncResult | null>(null);
  const [lastBackupFile, setLastBackupFile] = useState<DriveFileItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lastSyncedFingerprintRef = useRef<string>('');
  const syncInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    return subscribeWorkspaceToken((token) => {
      setAccessToken(token);
      if (!token) {
        setSessionAuthorized(false);
        lastSyncedFingerprintRef.current = '';
      }
    });
  }, []);

  const dataFingerprint = useMemo(() => {
    const latestMemberTs = members.reduce((acc, m) => {
      const ts = m.updatedAt || m.createdAt || '';
      return ts > acc ? ts : acc;
    }, '');
    const latestContribTs = contributions.reduce((acc, c) => {
      const ts = c.updatedAt || c.createdAt || '';
      return ts > acc ? ts : acc;
    }, '');
    const contribSum = contributions.reduce((sum, c) => sum + (c.status === 'voided' ? 0 : c.amountETB), 0);
    return [
      members.length,
      pledges.length,
      contributions.length,
      contribSum,
      latestMemberTs,
      latestContribTs,
      centerSettings.centerName,
      ethiopianYear,
      linkedSheetId,
    ].join('|');
  }, [members, pledges.length, contributions, centerSettings.centerName, ethiopianYear, linkedSheetId]);

  const selectSheetId = useCallback((sheetId: string) => {
    setLinkedSheetId(sheetId);
    if (sheetId) {
      localStorage.setItem(LINKED_SHEET_STORAGE_KEY, sheetId);
    } else {
      localStorage.removeItem(LINKED_SHEET_STORAGE_KEY);
    }
    lastSyncedFingerprintRef.current = '';
  }, []);

  const setAutoSyncEnabled = useCallback((enabled: boolean) => {
    setAutoSyncEnabledState(enabled);
    localStorage.setItem(AUTO_SYNC_PREF_KEY, String(enabled));
    if (!enabled) {
      setSessionAuthorized(false);
    }
  }, []);

  const pauseAutoSync = useCallback(() => {
    setAutoSyncEnabledState(false);
    localStorage.setItem(AUTO_SYNC_PREF_KEY, 'false');
    setSessionAuthorized(false);
  }, []);

  const executeSync = useCallback(
    async (token: string, targetSheetId: string, fingerprint: string) => {
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      setSyncing(true);
      setError(null);
      try {
        let resolvedSheetId = targetSheetId;
        if (!resolvedSheetId) {
          // Try finding an existing Al-Furqaan Ledger spreadsheet in Drive first
          const existingSheets = await listDriveFiles(token, {
            mimeType: 'application/vnd.google-apps.spreadsheet',
            nameContains: 'Al-Furqaan',
            pageSize: 5,
          });
          if (existingSheets.length > 0) {
            resolvedSheetId = existingSheets[0].id;
          } else {
            const title = `${centerSettings.centerName || 'Al-Furqaan'} Ledger (${ethiopianYear} E.C.)`;
            const created = await createAlFurqaanSpreadsheet(token, title);
            resolvedSheetId = created.spreadsheetId;
          }
          setLinkedSheetId(resolvedSheetId);
          localStorage.setItem(LINKED_SHEET_STORAGE_KEY, resolvedSheetId);
        }

        const [sheetResult, driveBackup] = await Promise.all([
          syncToGoogleSheet(token, resolvedSheetId, {
            members,
            pledges,
            pledgeHistory,
            obligations,
            contributions,
            centerSettings,
            ethiopianYear,
          }),
          upsertAutoBackupToDrive(token, {
            members,
            contributions,
            centerSettings,
          }),
        ]);

        lastSyncedFingerprintRef.current = fingerprint;
        setLastSheetResult(sheetResult);
        setLastBackupFile(driveBackup);
        setLastSyncedAt(formatEthiopianDate(new Date(), { includeTime: true }));
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) {
          setSessionAuthorized(false);
        }
        setError(err instanceof Error ? err.message : 'Auto-sync failed');
      } finally {
        syncInFlightRef.current = false;
        setSyncing(false);
      }
    },
    [members, pledges, pledgeHistory, obligations, contributions, centerSettings, ethiopianYear]
  );

  const authorizeAndSyncNow = useCallback(
    async (overrideSheetId?: string) => {
      if (!accessToken) return;
      const targetId = overrideSheetId !== undefined ? overrideSheetId : linkedSheetId;
      if (overrideSheetId !== undefined) {
        setLinkedSheetId(overrideSheetId);
        if (overrideSheetId) {
          localStorage.setItem(LINKED_SHEET_STORAGE_KEY, overrideSheetId);
        }
      }
      setAutoSyncEnabledState(true);
      localStorage.setItem(AUTO_SYNC_PREF_KEY, 'true');
      setSessionAuthorized(true);
      await executeSync(accessToken, targetId, dataFingerprint);
    },
    [accessToken, linkedSheetId, executeSync, dataFingerprint]
  );

  // Automatic debounced background sync whenever data changes while connected & authorized
  useEffect(() => {
    if (!accessToken || !autoSyncEnabled || !sessionAuthorized || dataLoading) return;
    if (lastSyncedFingerprintRef.current === dataFingerprint) return;

    const timer = window.setTimeout(() => {
      void executeSync(accessToken, linkedSheetId, dataFingerprint);
    }, 2200);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    accessToken,
    autoSyncEnabled,
    sessionAuthorized,
    dataLoading,
    dataFingerprint,
    linkedSheetId,
    executeSync,
  ]);

  return {
    accessToken,
    linkedSheetId,
    autoSyncEnabled,
    sessionAuthorized,
    syncing,
    lastSyncedAt,
    lastSheetResult,
    lastBackupFile,
    error,
    selectSheetId,
    setAutoSyncEnabled,
    authorizeAndSyncNow,
    pauseAutoSync,
    clearError: () => setError(null),
  };
}
