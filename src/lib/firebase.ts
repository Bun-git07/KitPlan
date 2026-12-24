import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(
  app,
  firebaseConfig.firestoreDatabaseId
); /* CRITICAL: The app will break without this line */
export const auth = getAuth(app);

// Google Drive OAuth (Client-side in-memory token caching only)
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];
const driveProvider = new GoogleAuthProvider();
DRIVE_SCOPES.forEach((scope) => driveProvider.addScope(scope));

let isSigningInDrive = false;
let cachedDriveAccessToken: string | null = null;

export const initGoogleDriveAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedDriveAccessToken) {
        onAuthSuccess?.(user, cachedDriveAccessToken);
      } else if (!isSigningInDrive) {
        cachedDriveAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedDriveAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleDriveSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningInDrive = true;
    const result = await signInWithPopup(auth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get Google Drive access token.');
    }
    cachedDriveAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedDriveAccessToken };
  } catch (error) {
    console.error('Google Drive sign in error:', error);
    throw error;
  } finally {
    isSigningInDrive = false;
  }
};

export const getGoogleDriveAccessToken = (): string | null => {
  return cachedDriveAccessToken;
};

export const logoutGoogleDrive = async (): Promise<void> => {
  await auth.signOut();
  cachedDriveAccessToken = null;
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate connection to Firestore on startup
export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export interface CloudWorkspaceBackup {
  id: string;
  name: string;
  description: string;
  color?: string;
  passwordHash: string;
  isDefault: boolean;
  tasks: Record<string, unknown>[];
  members: Record<string, unknown>[];
  folders: Record<string, unknown>[];
  notes: Record<string, unknown>[];
  files?: Record<string, unknown>[];
  createdAt: string;
  updatedAt: string;
}

interface WorkspaceRegistryDoc {
  id: string;
  workspaceIds: string[];
  updatedAt: string;
}

interface FileChunkDoc {
  id: string;
  workspaceId: string;
  fileId: string;
  chunkIndex: number;
  totalChunks: number;
  dataBase64: string;
  createdAt: string;
  updatedAt: string;
}

const COLLECTION_NAME = 'kitplan_workspaces';
const CHUNKS_SUBCOLLECTION = 'file_chunks';
const META_COLLECTION = 'kitplan_meta';
const REGISTRY_DOC_ID = 'registry';
const DEFAULT_WORKSPACE_ID = 'ws-hospital-pharmacy';

export const CLOUD_CHUNK_RAW_BYTES = 512 * 1024; // 512 KB raw binary per chunk
export const CLOUD_CHUNKED_FILE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB max per file
export const CLOUD_MAX_CHUNKS_PER_FILE = 22;

function sanitizeString(val: unknown, maxLen: number, fallback = ''): string {
  const str = typeof val === 'string' ? val : fallback;
  return str.slice(0, maxLen);
}

function sanitizeSafeFirestoreId(val: unknown, fallback = ''): string {
  const cleaned = sanitizeString(val, 128, fallback).replace(
    /[^a-zA-Z0-9_-]/g,
    '_'
  );
  return cleaned || fallback;
}

/**
 * Recursively strips `undefined` properties and converts any non-plain values
 * into Firestore-compatible JSON values.
 */
function sanitizeForFirestore<T>(input: T): T {
  try {
    return JSON.parse(JSON.stringify(input)) as T;
  } catch {
    return input;
  }
}

function sanitizeMapArray(
  arr: unknown,
  maxItems: number
): Record<string, unknown>[] {
  if (!Array.isArray(arr)) return [];
  const cleaned: Record<string, unknown>[] = [];
  for (const item of arr) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      cleaned.push(sanitizeForFirestore(item as Record<string, unknown>));
      if (cleaned.length >= maxItems) break;
    }
  }
  return cleaned;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000; // 32 KB slice avoids call-stack limits
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    const sub = bytes.subarray(offset, offset + CHUNK);
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Reads the single-document workspace registry from /kitplan_meta/registry.
 */
async function readWorkspaceRegistryIds(): Promise<string[]> {
  const regPath = `${META_COLLECTION}/${REGISTRY_DOC_ID}`;
  try {
    const regSnap = await getDoc(doc(db, META_COLLECTION, REGISTRY_DOC_ID));
    if (!regSnap.exists()) {
      return [DEFAULT_WORKSPACE_ID];
    }
    const data = regSnap.data() as WorkspaceRegistryDoc;
    const ids = Array.isArray(data?.workspaceIds)
      ? data.workspaceIds.filter(
          (item): item is string =>
            typeof item === 'string' &&
            item.length > 0 &&
            item.length <= 128 &&
            /^[a-zA-Z0-9_-]+$/.test(item)
        )
      : [];
    if (!ids.includes(DEFAULT_WORKSPACE_ID)) {
      ids.unshift(DEFAULT_WORKSPACE_ID);
    }
    return ids.slice(0, 50);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, regPath);
  }
}

/**
 * Updates the single-document workspace registry at /kitplan_meta/registry.
 */
async function updateWorkspaceRegistryIds(
  addId?: string,
  removeId?: string
): Promise<void> {
  const regPath = `${META_COLLECTION}/${REGISTRY_DOC_ID}`;
  const currentIds = await readWorkspaceRegistryIds();
  const idSet = new Set<string>(currentIds);
  if (addId) idSet.add(addId);
  if (removeId) idSet.delete(removeId);

  const nextIds = Array.from(idSet)
    .filter(
      (id) =>
        typeof id === 'string' &&
        id.length >= 1 &&
        id.length <= 128 &&
        /^[a-zA-Z0-9_-]+$/.test(id)
    )
    .slice(0, 50);
  const nowIso = new Date().toISOString().slice(0, 64);

  const payload: WorkspaceRegistryDoc = {
    id: REGISTRY_DOC_ID,
    workspaceIds: nextIds,
    updatedAt: nowIso,
  };

  try {
    await setDoc(doc(db, META_COLLECTION, REGISTRY_DOC_ID), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, regPath);
  }
}

/**
 * Fetches all cloud-persisted workspace snapshots using strictly single-document getDoc calls
 * (zero collection list queries).
 */
export async function fetchCloudWorkspaces(): Promise<CloudWorkspaceBackup[]> {
  const ids = await readWorkspaceRegistryIds();
  const results: CloudWorkspaceBackup[] = [];

  for (const wsId of ids) {
    const docPath = `${COLLECTION_NAME}/${wsId}`;
    try {
      const snap = await getDoc(doc(db, COLLECTION_NAME, wsId));
      if (snap.exists()) {
        const d = snap.data() as CloudWorkspaceBackup;
        if (d && typeof d.id === 'string') {
          results.push(d);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
  }

  return results;
}

/**
 * Persists a workspace snapshot to Firestore with defensive volumetric bounds matching firebase-blueprint.json
 * and registers its ID in /kitplan_meta/registry.
 */
export async function saveCloudWorkspaceBackup(
  backup: CloudWorkspaceBackup
): Promise<void> {
  const safeId = sanitizeSafeFirestoreId(backup.id, DEFAULT_WORKSPACE_ID);
  const docPath = `${COLLECTION_NAME}/${safeId}`;
  const docRef = doc(db, COLLECTION_NAME, safeId);
  const nowIso = new Date().toISOString().slice(0, 64);

  let preservedCreatedAt =
    sanitizeString(backup.createdAt, 64, nowIso) || nowIso;
  let preservedIsDefault = Boolean(backup.isDefault);

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Partial<CloudWorkspaceBackup>;
      if (
        typeof existingData.createdAt === 'string' &&
        existingData.createdAt.length >= 1 &&
        existingData.createdAt.length <= 64
      ) {
        preservedCreatedAt = existingData.createdAt;
      }
      if (typeof existingData.isDefault === 'boolean') {
        preservedIsDefault = existingData.isDefault;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  const payload: CloudWorkspaceBackup = {
    id: safeId,
    name:
      sanitizeString(backup.name, 200, 'Untitled Workspace') ||
      'Untitled Workspace',
    description: sanitizeString(backup.description, 2000, ''),
    color: sanitizeString(backup.color, 32, 'indigo') || 'indigo',
    passwordHash: sanitizeString(backup.passwordHash, 300, ''),
    isDefault: preservedIsDefault,
    tasks: sanitizeMapArray(backup.tasks, 100),
    members: sanitizeMapArray(backup.members, 50),
    folders: sanitizeMapArray(backup.folders, 200),
    notes: sanitizeMapArray(backup.notes, 200),
    files: sanitizeMapArray(backup.files, 100),
    createdAt: preservedCreatedAt,
    updatedAt: nowIso,
  };

  try {
    await setDoc(docRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }

  await updateWorkspaceRegistryIds(safeId, undefined);
}

/**
 * Splits a file up to 10 MB into <= 512 KB raw binary chunks and stores each chunk
 * inside /kitplan_workspaces/{workspaceId}/file_chunks/{fileId}_c{index}.
 */
export async function uploadFileChunksToFirestore(
  workspaceId: string,
  fileId: string,
  blob: Blob,
  onProgress?: (completedChunks: number, totalChunks: number) => void
): Promise<number> {
  if (blob.size > CLOUD_CHUNKED_FILE_MAX_BYTES) {
    throw new Error('File exceeds the 10 MB chunked Cloud Storage limit.');
  }

  const safeWsId = sanitizeSafeFirestoreId(workspaceId, DEFAULT_WORKSPACE_ID);
  const safeFileId = sanitizeSafeFirestoreId(fileId, 'file');
  const totalChunks = Math.max(
    1,
    Math.ceil(blob.size / CLOUD_CHUNK_RAW_BYTES)
  );
  if (totalChunks > CLOUD_MAX_CHUNKS_PER_FILE) {
    throw new Error('File exceeds maximum allowed chunk count.');
  }

  const nowIso = new Date().toISOString().slice(0, 64);

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CLOUD_CHUNK_RAW_BYTES;
    const end = Math.min(blob.size, start + CLOUD_CHUNK_RAW_BYTES);
    const slice = blob.slice(start, end);
    const buffer = await slice.arrayBuffer();
    const dataBase64 = uint8ArrayToBase64(new Uint8Array(buffer));

    const chunkId = `${safeFileId}_c${i}`.slice(0, 128);
    const chunkPath = `${COLLECTION_NAME}/${safeWsId}/${CHUNKS_SUBCOLLECTION}/${chunkId}`;
    const chunkRef = doc(
      db,
      COLLECTION_NAME,
      safeWsId,
      CHUNKS_SUBCOLLECTION,
      chunkId
    );

    const chunkPayload: FileChunkDoc = {
      id: chunkId,
      workspaceId: safeWsId,
      fileId: safeFileId,
      chunkIndex: i,
      totalChunks,
      dataBase64,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      await setDoc(chunkRef, chunkPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, chunkPath);
    }

    onProgress?.(i + 1, totalChunks);
  }

  return totalChunks;
}

/**
 * Fetches deterministic chunk documents (${fileId}_c0..cN) and reassembles them into a Blob.
 */
export async function downloadFileChunksFromFirestore(
  workspaceId: string,
  fileId: string,
  chunkCount: number,
  mimeType = 'application/octet-stream'
): Promise<Blob | null> {
  const safeWsId = sanitizeSafeFirestoreId(workspaceId, DEFAULT_WORKSPACE_ID);
  const safeFileId = sanitizeSafeFirestoreId(fileId, '');
  if (!safeFileId || chunkCount <= 0 || chunkCount > CLOUD_MAX_CHUNKS_PER_FILE) {
    return null;
  }

  const parts: BlobPart[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const chunkId = `${safeFileId}_c${i}`.slice(0, 128);
    const chunkPath = `${COLLECTION_NAME}/${safeWsId}/${CHUNKS_SUBCOLLECTION}/${chunkId}`;
    try {
      const snap = await getDoc(
        doc(db, COLLECTION_NAME, safeWsId, CHUNKS_SUBCOLLECTION, chunkId)
      );
      if (!snap.exists()) {
        return null;
      }
      const data = snap.data() as Partial<FileChunkDoc>;
      if (typeof data.dataBase64 !== 'string') {
        return null;
      }
      const chunkBytes = base64ToUint8Array(data.dataBase64);
      parts.push(chunkBytes.slice().buffer);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, chunkPath);
    }
  }

  return new Blob(parts, { type: mimeType || 'application/octet-stream' });
}

/**
 * Deletes all deterministic chunk documents for a chunked file.
 */
export async function deleteFileChunksFromFirestore(
  workspaceId: string,
  fileId: string,
  chunkCount: number
): Promise<void> {
  const safeWsId = sanitizeSafeFirestoreId(workspaceId, DEFAULT_WORKSPACE_ID);
  const safeFileId = sanitizeSafeFirestoreId(fileId, '');
  if (!safeFileId || chunkCount <= 0) return;

  const limit = Math.min(chunkCount, CLOUD_MAX_CHUNKS_PER_FILE);
  for (let i = 0; i < limit; i++) {
    const chunkId = `${safeFileId}_c${i}`.slice(0, 128);
    const chunkPath = `${COLLECTION_NAME}/${safeWsId}/${CHUNKS_SUBCOLLECTION}/${chunkId}`;
    try {
      await deleteDoc(
        doc(db, COLLECTION_NAME, safeWsId, CHUNKS_SUBCOLLECTION, chunkId)
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, chunkPath);
    }
  }
}

/**
 * Deletes a workspace snapshot from Firestore and removes its ID from /kitplan_meta/registry.
 */
export async function deleteCloudWorkspaceBackup(
  workspaceId: string
): Promise<void> {
  const safeId = sanitizeSafeFirestoreId(workspaceId, '');
  if (!safeId) return;
  const docPath = `${COLLECTION_NAME}/${safeId}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }

  await updateWorkspaceRegistryIds(undefined, safeId);
}
