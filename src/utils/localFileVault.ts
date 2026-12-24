import { FileStorageMode, WorkspaceFileItem } from '../types/kitplan';

const DB_NAME = 'kitplan_browser_file_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'workspace_files';

export interface VaultedWorkspaceFile {
  id: string;
  workspaceId: string;
  folderId: string | null;
  name: string;
  mimeType: string;
  size: number;
  storageMode: FileStorageMode;
  blob: Blob;
  createdAt: string;
  updatedAt: string;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('workspaceId', 'workspaceId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function saveUploadedFilesToBrowserVault(
  workspaceId: string,
  createdItems: WorkspaceFileItem[],
  rawFiles: File[]
): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (let i = 0; i < createdItems.length; i++) {
        const item = createdItems[i];
        const raw = rawFiles[i];
        if (!item || !raw) continue;
        const record: VaultedWorkspaceFile = {
          id: item.id,
          workspaceId,
          folderId: item.folderId || null,
          name: item.name,
          mimeType: item.mimeType || raw.type || 'application/octet-stream',
          size: item.size || raw.size || 0,
          storageMode: item.storageMode === 'local' ? 'local' : 'cloud',
          blob: raw.slice(0, raw.size, raw.type),
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || new Date().toISOString(),
        };
        store.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB quota/privacy mode errors
  }
}

export async function updateFileMetaInBrowserVault(
  fileId: string,
  updates: {
    name?: string;
    folderId?: string | null;
    storageMode?: FileStorageMode;
  }
): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(fileId);
      getReq.onsuccess = () => {
        const existing = getReq.result as VaultedWorkspaceFile | undefined;
        if (existing) {
          const updated: VaultedWorkspaceFile = {
            ...existing,
            ...(updates.name !== undefined ? { name: updates.name } : {}),
            ...(updates.folderId !== undefined
              ? { folderId: updates.folderId }
              : {}),
            ...(updates.storageMode !== undefined
              ? { storageMode: updates.storageMode }
              : {}),
            updatedAt: new Date().toISOString(),
          };
          store.put(updated);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB errors
  }
}

export async function removeFileFromBrowserVault(fileId: string): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(fileId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB errors
  }
}

export async function getWorkspaceFilesFromBrowserVault(
  workspaceId: string
): Promise<VaultedWorkspaceFile[]> {
  try {
    const db = await openVaultDb();
    const items = await new Promise<VaultedWorkspaceFile[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('workspaceId');
      const req = index.getAll(workspaceId);
      req.onsuccess = () => resolve((req.result as VaultedWorkspaceFile[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items;
  } catch {
    return [];
  }
}

export async function getFileBlobFromBrowserVault(
  fileId: string
): Promise<Blob | null> {
  try {
    const db = await openVaultDb();
    const record = await new Promise<VaultedWorkspaceFile | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(fileId);
        req.onsuccess = () =>
          resolve(req.result as VaultedWorkspaceFile | undefined);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    return record?.blob || null;
  } catch {
    return null;
  }
}

