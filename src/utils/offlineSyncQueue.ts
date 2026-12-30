import { Contribution } from '../types';
import { normalizeTxRef } from './smsRefExtractor';

export const OFFLINE_QUEUE_STORAGE_KEY = 'ALFURQAN_offline_field_queue_v1';

export type OfflineQueuedContributionPayload = Omit<
  Contribution,
  'id' | 'recordedBy' | 'createdAt' | 'updatedAt'
> & {
  ethiopianMonths?: string[];
};

export interface OfflineSyncQueueItem {
  queueId: string;
  type: 'contribution';
  queuedAt: string;
  payload: OfflineQueuedContributionPayload;
  attempts: number;
  lastError?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getSafeStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function loadOfflineSyncQueue(storage?: StorageLike): OfflineSyncQueueItem[] {
  const store = getSafeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is OfflineSyncQueueItem =>
        Boolean(item && typeof item.queueId === 'string' && item.type === 'contribution' && item.payload)
    );
  } catch {
    return [];
  }
}

export function saveOfflineSyncQueue(items: OfflineSyncQueueItem[], storage?: StorageLike): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota errors
  }
}

export function isDuplicateQueuedContribution(
  candidate: OfflineQueuedContributionPayload,
  existingContributions: Contribution[],
  currentQueue: OfflineSyncQueueItem[]
): { duplicate: boolean; reason?: 'duplicate_receipt' | 'duplicate_tx_ref' } {
  const cleanReceipt = (candidate.receiptNumber || '').trim().toUpperCase();
  const cleanTxRef = normalizeTxRef(candidate.transactionReference || '');

  if (cleanReceipt) {
    const inLedger = existingContributions.some(
      (c) => (c.receiptNumber || '').trim().toUpperCase() === cleanReceipt
    );
    const inQueue = currentQueue.some(
      (q) => (q.payload.receiptNumber || '').trim().toUpperCase() === cleanReceipt
    );
    if (inLedger || inQueue) {
      return { duplicate: true, reason: 'duplicate_receipt' };
    }
  }

  if (cleanTxRef) {
    const inLedger = existingContributions.some(
      (c) =>
        c.status !== 'voided' &&
        normalizeTxRef(c.transactionReference || '') === cleanTxRef
    );
    const inQueue = currentQueue.some(
      (q) => normalizeTxRef(q.payload.transactionReference || '') === cleanTxRef
    );
    if (inLedger || inQueue) {
      return { duplicate: true, reason: 'duplicate_tx_ref' };
    }
  }

  return { duplicate: false };
}

export function enqueueOfflineContribution(
  payload: OfflineQueuedContributionPayload,
  existingContributions: Contribution[],
  storage?: StorageLike
): {
  ok: boolean;
  reason?: 'duplicate_receipt' | 'duplicate_tx_ref';
  queue: OfflineSyncQueueItem[];
  addedItem?: OfflineSyncQueueItem;
} {
  const currentQueue = loadOfflineSyncQueue(storage);
  const dupCheck = isDuplicateQueuedContribution(payload, existingContributions, currentQueue);
  if (dupCheck.duplicate) {
    return {
      ok: false,
      reason: dupCheck.reason,
      queue: currentQueue,
    };
  }

  const item: OfflineSyncQueueItem = {
    queueId: `alf_q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type: 'contribution',
    queuedAt: new Date().toISOString(),
    payload,
    attempts: 0,
  };

  const nextQueue = [...currentQueue, item];
  saveOfflineSyncQueue(nextQueue, storage);
  return {
    ok: true,
    queue: nextQueue,
    addedItem: item,
  };
}

export function removeOfflineQueueItem(queueId: string, storage?: StorageLike): OfflineSyncQueueItem[] {
  const current = loadOfflineSyncQueue(storage);
  const next = current.filter((item) => item.queueId !== queueId);
  saveOfflineSyncQueue(next, storage);
  return next;
}

export async function flushOfflineSyncQueue(params: {
  existingContributions: Contribution[];
  dispatchContribution: (payload: OfflineQueuedContributionPayload) => Promise<void>;
  storage?: StorageLike;
}): Promise<{
  syncedCount: number;
  skippedDuplicateCount: number;
  failedCount: number;
  remainingQueue: OfflineSyncQueueItem[];
}> {
  const currentQueue = loadOfflineSyncQueue(params.storage);
  if (currentQueue.length === 0) {
    return {
      syncedCount: 0,
      skippedDuplicateCount: 0,
      failedCount: 0,
      remainingQueue: [],
    };
  }

  const remaining: OfflineSyncQueueItem[] = [];
  let syncedCount = 0;
  let skippedDuplicateCount = 0;
  let failedCount = 0;

  // Track references flushed within this batch too
  const seenReceipts = new Set(
    params.existingContributions.map((c) => (c.receiptNumber || '').trim().toUpperCase()).filter(Boolean)
  );
  const seenTxRefs = new Set(
    params.existingContributions
      .filter((c) => c.status !== 'voided')
      .map((c) => normalizeTxRef(c.transactionReference || ''))
      .filter(Boolean)
  );

  for (const item of currentQueue) {
    const cleanReceipt = (item.payload.receiptNumber || '').trim().toUpperCase();
    const cleanTxRef = normalizeTxRef(item.payload.transactionReference || '');

    if ((cleanReceipt && seenReceipts.has(cleanReceipt)) || (cleanTxRef && seenTxRefs.has(cleanTxRef))) {
      skippedDuplicateCount += 1;
      continue;
    }

    try {
      await params.dispatchContribution(item.payload);
      if (cleanReceipt) seenReceipts.add(cleanReceipt);
      if (cleanTxRef) seenTxRefs.add(cleanTxRef);
      syncedCount += 1;
    } catch (err) {
      failedCount += 1;
      remaining.push({
        ...item,
        attempts: (item.attempts || 0) + 1,
        lastError: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  saveOfflineSyncQueue(remaining, params.storage);
  return {
    syncedCount,
    skippedDuplicateCount,
    failedCount,
    remainingQueue: remaining,
  };
}
