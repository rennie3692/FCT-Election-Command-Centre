import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AppEnvironment, DashboardSnapshot, SubmissionPayload } from '../types/election';

export interface OfflineDraftRecord {
  key: string; // `${environment}:${contestId}:${areaCouncilId}`
  environment: AppEnvironment;
  contestId: string;
  areaCouncilId: string;
  contestTitle: string;
  areaCouncilName: string;
  payload: Omit<SubmissionPayload, 'clientSubmissionId'>;
  savedAt: string;
}

export interface QueuedSubmissionRecord {
  clientSubmissionId: string;
  environment: AppEnvironment;
  contestTitle: string;
  areaCouncilName: string;
  payload: SubmissionPayload;
  syncState: 'pending' | 'synchronised' | 'conflict_detected' | 'failed';
  serverMessage: string | null;
  queuedAt: string;
  syncedAt: string | null;
}

interface FctEccDbSchema extends DBSchema {
  publicCache: {
    key: string;
    value: {
      key: string;
      snapshot: DashboardSnapshot;
      cachedAt: string;
    };
  };
  drafts: {
    key: string;
    value: OfflineDraftRecord;
  };
  submissionQueue: {
    key: string;
    value: QueuedSubmissionRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<FctEccDbSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<FctEccDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<FctEccDbSchema>('fct-ecc-offline-db', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('publicCache')) {
          db.createObjectStore('publicCache', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('submissionQueue')) {
          db.createObjectStore('submissionQueue', { keyPath: 'clientSubmissionId' });
        }
      },
    });
  }
  return dbPromise;
}

export async function cachePublicSnapshot(snapshot: DashboardSnapshot): Promise<void> {
  if (snapshot.environment !== 'production') return;
  const db = await getDb();
  await db.put('publicCache', {
    key: 'production-latest',
    snapshot,
    cachedAt: new Date().toISOString(),
  });
}

export async function loadCachedPublicSnapshot(): Promise<{
  snapshot: DashboardSnapshot;
  cachedAt: string;
} | null> {
  try {
    const db = await getDb();
    const record = await db.get('publicCache', 'production-latest');
    return record ? { snapshot: record.snapshot, cachedAt: record.cachedAt } : null;
  } catch {
    return null;
  }
}

export async function saveOfflineDraft(draft: OfflineDraftRecord): Promise<void> {
  const db = await getDb();
  await db.put('drafts', draft);
}

export async function listOfflineDrafts(environment: AppEnvironment): Promise<OfflineDraftRecord[]> {
  const db = await getDb();
  const all = await db.getAll('drafts');
  return all.filter((d) => d.environment === environment).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function deleteOfflineDraft(key: string): Promise<void> {
  const db = await getDb();
  await db.delete('drafts', key);
}

export async function enqueueOfflineSubmission(record: QueuedSubmissionRecord): Promise<void> {
  const db = await getDb();
  await db.put('submissionQueue', record);
}

export async function listQueuedSubmissions(environment?: AppEnvironment): Promise<QueuedSubmissionRecord[]> {
  const db = await getDb();
  const all = await db.getAll('submissionQueue');
  return (environment ? all.filter((q) => q.environment === environment) : all).sort((a, b) =>
    b.queuedAt.localeCompare(a.queuedAt)
  );
}

export async function updateQueuedSubmission(record: QueuedSubmissionRecord): Promise<void> {
  const db = await getDb();
  await db.put('submissionQueue', record);
}

export async function removeQueuedSubmission(clientSubmissionId: string): Promise<void> {
  const db = await getDb();
  await db.delete('submissionQueue', clientSubmissionId);
}

/**
 * Clears staff drafts and queued submissions from IndexedDB on logout or account deactivation.
 * Retains non-sensitive public production cache.
 */
export async function clearSensitiveLocalData(): Promise<void> {
  try {
    const db = await getDb();
    await db.clear('drafts');
    await db.clear('submissionQueue');
  } catch {
    // Ignore storage clear errors in private browsing modes
  }
}
