import type { SavedProjectSummary } from '../types/editor';

export interface StoredProjectRecord extends SavedProjectSummary {
  glbBuffer: ArrayBuffer;
}

const DB_NAME = 'lumenglb_projects_v1';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
export const AUTOSAVE_PROJECT_ID = '__lumenglb_autosave__';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open local project storage.'));
  });
}

function toSummary(record: StoredProjectRecord): SavedProjectSummary {
  return {
    id: record.id,
    name: record.name,
    fileName: record.fileName,
    triangles: record.triangles,
    lightCount: record.lightCount,
    clipCount: record.clipCount,
    byteLength: record.byteLength,
    thumbnailDataUrl: record.thumbnailDataUrl,
    updatedAt: record.updatedAt,
    isAutoSave: record.isAutoSave,
  };
}

export async function saveProjectRecord(record: StoredProjectRecord): Promise<SavedProjectSummary> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve(toSummary(record));
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save project.'));
    };
  });
}

export async function listSavedProjects(): Promise<SavedProjectSummary[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      db.close();
      const items = (req.result as StoredProjectRecord[]).map(toSummary);
      // Sort autosave first if present, then newest first
      items.sort((a, b) => {
        if (a.isAutoSave !== b.isAutoSave) return a.isAutoSave ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
      resolve(items);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Failed to read saved projects.'));
    };
  });
}

export async function loadProjectRecord(id: string): Promise<StoredProjectRecord | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as StoredProjectRecord) ?? null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Failed to load project.'));
    };
  });
}

export async function deleteProjectRecord(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete project.'));
    };
  });
}

export async function renameProjectRecord(id: string, name: string): Promise<SavedProjectSummary | null> {
  const existing = await loadProjectRecord(id);
  if (!existing) return null;
  const updated: StoredProjectRecord = {
    ...existing,
    name: name.trim() || existing.name,
    updatedAt: Date.now(),
  };
  return saveProjectRecord(updated);
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}
