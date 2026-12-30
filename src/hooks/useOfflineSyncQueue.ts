import { useCallback, useEffect, useRef, useState } from 'react';
import { Contribution } from '../types';
import {
  OfflineQueuedContributionPayload,
  OfflineSyncQueueItem,
  enqueueOfflineContribution,
  flushOfflineSyncQueue,
  loadOfflineSyncQueue,
  removeOfflineQueueItem,
} from '../utils/offlineSyncQueue';

interface UseOfflineSyncQueueOptions {
  isOnline: boolean;
  canDispatch: boolean;
  contributions: Contribution[];
  dispatchContribution: (payload: OfflineQueuedContributionPayload) => Promise<void>;
  onFlushed?: (summary: { syncedCount: number; skippedDuplicateCount: number; failedCount: number }) => void;
}

export function useOfflineSyncQueue({
  isOnline,
  canDispatch,
  contributions,
  dispatchContribution,
  onFlushed,
}: UseOfflineSyncQueueOptions) {
  const [queue, setQueue] = useState<OfflineSyncQueueItem[]>(() => loadOfflineSyncQueue());
  const [syncing, setSyncing] = useState(false);
  const flushingRef = useRef(false);

  const enqueueContribution = useCallback(
    (payload: OfflineQueuedContributionPayload) => {
      const result = enqueueOfflineContribution(payload, contributions);
      setQueue(result.queue);
      return result;
    },
    [contributions]
  );

  const removeItem = useCallback((queueId: string) => {
    const next = removeOfflineQueueItem(queueId);
    setQueue(next);
  }, []);

  const flushNow = useCallback(async () => {
    if (flushingRef.current || !isOnline || !canDispatch) return;
    const latest = loadOfflineSyncQueue();
    if (latest.length === 0) {
      setQueue([]);
      return;
    }

    flushingRef.current = true;
    setSyncing(true);
    try {
      const result = await flushOfflineSyncQueue({
        existingContributions: contributions,
        dispatchContribution,
      });
      setQueue(result.remainingQueue);
      if (result.syncedCount > 0 || result.skippedDuplicateCount > 0 || result.failedCount > 0) {
        onFlushed?.({
          syncedCount: result.syncedCount,
          skippedDuplicateCount: result.skippedDuplicateCount,
          failedCount: result.failedCount,
        });
      }
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
  }, [isOnline, canDispatch, contributions, dispatchContribution, onFlushed]);

  useEffect(() => {
    if (isOnline && canDispatch && queue.length > 0 && !flushingRef.current) {
      const timer = window.setTimeout(() => {
        void flushNow();
      }, 650);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isOnline, canDispatch, queue.length, flushNow]);

  return {
    queue,
    syncing,
    enqueueContribution,
    removeItem,
    flushNow,
  };
}
