/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ExistingTeamPlanner, {
  PHASES_STORAGE_PREFIX,
} from './components/ExistingTeamPlanner';
import {
  BuiltInNoteEditorModal,
  UniversalFilePreviewModal,
} from './components/NoteEditorAndFilePreviewModal';
import { WorkspaceSidebarExplorer } from './components/WorkspaceSidebarExplorer';
import {
  COLOR_PALETTES,
  DEFAULT_CUSTOM_PHASES,
  getColorPalette,
  getMemberInitials,
  PHASES,
  ProjectTask,
  STORAGE_KEY,
  THEME_KEY,
  WORKSPACE_COLOR_KEYS,
  WorkspaceColorKey,
} from './data/plannerData';
import {
  CLOUD_CHUNKED_FILE_MAX_BYTES,
  CloudWorkspaceBackup,
  deleteCloudWorkspaceBackup,
  deleteFileChunksFromFirestore,
  downloadFileChunksFromFirestore,
  getGoogleDriveAccessToken,
  googleDriveSignIn,
  initGoogleDriveAuth,
  logoutGoogleDrive,
  saveCloudWorkspaceBackup,
  uploadFileChunksToFirestore,
} from './lib/firebase';
import {
  FileStorageMode,
  WorkspaceFileItem,
  WorkspaceFullPayload,
  WorkspaceNoteItem,
  WorkspaceSummary,
} from './types/kitplan';
import { triggerBlobDownload } from './utils/download';
import {
  deleteGoogleDriveFile,
  downloadGoogleDriveFileBlob,
  uploadFileToGoogleDrive,
} from './utils/googleDrive';
import {
  getFileBlobFromBrowserVault,
  getWorkspaceFilesFromBrowserVault,
  removeFileFromBrowserVault,
  saveUploadedFilesToBrowserVault,
  updateFileMetaInBrowserVault,
} from './utils/localFileVault';

export default function App() {
  // Theme state (defaults to dark mode to match the existing site)
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved !== 'light';
    } catch {
      return true;
    }
  });

  // KitPlan Hub state
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [isLoadingHub, setIsLoadingHub] = useState<boolean>(true);
  const [hubSearch, setHubSearch] = useState<string>('');
  const [hubLayout, setHubLayout] = useState<'grid' | 'list'>('grid');
  const [isSetupGuideOpen, setIsSetupGuideOpen] = useState<boolean>(false);
  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname === '[::1]');

  // Create New Workspace Modal state (fresh start by default!)
  const [isCreateWsOpen, setIsCreateWsOpen] = useState<boolean>(false);
  const [createName, setCreateName] = useState<string>('');
  const [createDesc, setCreateDesc] = useState<string>('');
  const [createColor, setCreateColor] = useState<WorkspaceColorKey>('indigo');
  const [createPassword, setCreatePassword] = useState<string>('');
  const [createMembers, setCreateMembers] = useState<
    Array<{ name: string; color: WorkspaceColorKey }>
  >([]);
  const [memberInput, setMemberInput] = useState<string>('');
  const [memberColorInput, setMemberColorInput] =
    useState<WorkspaceColorKey>('indigo');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreatingSubmitting, setIsCreatingSubmitting] =
    useState<boolean>(false);

  // Password Unlock / First-Run Claim Modal state
  const [unlockTarget, setUnlockTarget] = useState<WorkspaceSummary | null>(
    null
  );
  const [unlockPassword, setUnlockPassword] = useState<string>('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isUnlockSubmitting, setIsUnlockSubmitting] = useState<boolean>(false);

  // Delete Workspace (Password Required) Modal state
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deletePassword, setDeletePassword] = useState<string>('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleteSubmitting, setIsDeleteSubmitting] = useState<boolean>(false);

  // Active unlocked workspace session (token held strictly in React memory)
  const [activeToken, setActiveToken] = useState<string | null>(null);
  const [activeWorkspaceData, setActiveWorkspaceData] =
    useState<WorkspaceFullPayload | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [isUploadingFiles, setIsUploadingFiles] = useState<boolean>(false);

  // Google Drive Auth & Upload Progress / Error / Delete Confirmation state
  const [driveToken, setDriveToken] = useState<string | null>(() =>
    getGoogleDriveAccessToken()
  );
  const [driveUserEmail, setDriveUserEmail] = useState<string | null>(null);
  const [isDriveSigningIn, setIsDriveSigningIn] = useState<boolean>(false);
  const [uploadProgressLabel, setUploadProgressLabel] = useState<string | null>(
    null
  );
  const [uploadProgressPercent, setUploadProgressPercent] = useState<
    number | null
  >(null);
  const [uploadErrorBanner, setUploadErrorBanner] = useState<{
    message: string;
    oversizedFiles?: File[];
    targetFolderId: string | null;
  } | null>(null);
  const [driveDeleteTarget, setDriveDeleteTarget] =
    useState<WorkspaceFileItem | null>(null);
  const [isDeletingDriveFile, setIsDeletingDriveFile] =
    useState<boolean>(false);
  const hydratingFilesRef = useRef<Map<string, Promise<void>>>(new Map());

  // Workspace Settings & Customization Modal state
  const [isSettingsModalOpen, setIsSettingsModalOpen] =
    useState<boolean>(false);
  const [settingsName, setSettingsName] = useState<string>('');
  const [settingsDesc, setSettingsDesc] = useState<string>('');
  const [settingsColor, setSettingsColor] =
    useState<WorkspaceColorKey>('indigo');
  const [settingsCurrentPassword, setSettingsCurrentPassword] =
    useState<string>('');
  const [settingsNewPassword, setSettingsNewPassword] = useState<string>('');
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [isSettingsSubmitting, setIsSettingsSubmitting] =
    useState<boolean>(false);

  // Per-workspace customizable phases state (shared between Planner and Settings modal)
  const [customPhases, setCustomPhases] = useState<string[]>([]);
  const [editingPhaseIndex, setEditingPhaseIndex] = useState<number | null>(
    null
  );
  const [editingPhaseValue, setEditingPhaseValue] = useState<string>('');
  const [newPhaseInput, setNewPhaseInput] = useState<string>('');

  // Active Note Editor or File Preview modal
  const [activeNote, setActiveNote] = useState<WorkspaceNoteItem | null>(null);
  const [previewFile, setPreviewFile] = useState<WorkspaceFileItem | null>(
    null
  );

  // Toast Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2600);
  }, []);

  useEffect(() => {
    const unsubscribe = initGoogleDriveAuth(
      (user, token) => {
        setDriveToken(token);
        setDriveUserEmail(user.email || user.displayName || 'Connected');
      },
      () => {
        setDriveToken(null);
        setDriveUserEmail(null);
      }
    );
    return unsubscribe;
  }, []);

  // Keep canonical, og:url, and social card image URLs aligned with the active deployment origin
  useEffect(() => {
    try {
      const origin = window.location.origin;
      const canonicalUrl = `${origin}${window.location.pathname}`;
      const absoluteOgImage = `${origin}/og-image.png`;

      let canonicalLink = document.querySelector<HTMLLinkElement>(
        'link[rel="canonical"]'
      );
      if (!canonicalLink) {
        canonicalLink = document.createElement('link');
        canonicalLink.rel = 'canonical';
        document.head.appendChild(canonicalLink);
      }
      canonicalLink.href = canonicalUrl;

      let ogUrlMeta = document.querySelector<HTMLMetaElement>(
        'meta[property="og:url"]'
      );
      if (!ogUrlMeta) {
        ogUrlMeta = document.createElement('meta');
        ogUrlMeta.setAttribute('property', 'og:url');
        document.head.appendChild(ogUrlMeta);
      }
      ogUrlMeta.content = canonicalUrl;

      const ogImageMeta = document.querySelector<HTMLMetaElement>(
        'meta[property="og:image"]'
      );
      if (ogImageMeta) {
        ogImageMeta.content = absoluteOgImage;
      }

      const twitterImageMeta = document.querySelector<HTMLMetaElement>(
        'meta[name="twitter:image"]'
      );
      if (twitterImageMeta) {
        twitterImageMeta.content = absoluteOgImage;
      }
    } catch {
      // ignore non-browser DOM issues
    }
  }, []);

  const handleIfSessionExpired = useCallback(
    (res: Response): boolean => {
      if (res.status !== 401) return false;
      const currentWs = activeWorkspaceData?.workspace;
      setActiveToken(null);
      setActiveWorkspaceData(null);
      setActiveNote(null);
      setPreviewFile(null);
      setIsSettingsModalOpen(false);
      setSelectedFolderId(null);

      if (currentWs) {
        const matched = workspaces.find((w) => w.id === currentWs.id);
        setUnlockTarget(
          matched || {
            id: currentWs.id,
            name: currentWs.name,
            description: currentWs.description || '',
            color: currentWs.color || 'indigo',
            isDefault: Boolean(currentWs.isDefault),
            requiresPasswordSetup: false,
            memberCount: activeWorkspaceData?.members.length || 0,
            fileCount: activeWorkspaceData?.files.length || 0,
            noteCount: activeWorkspaceData?.notes.length || 0,
            members: [],
            createdAt: currentWs.createdAt,
            updatedAt: currentWs.updatedAt,
          }
        );
        setUnlockPassword('');
        setUnlockError(
          'Your workspace session expired. Please enter the password to continue.'
        );
      }
      showToast('Session expired — please unlock the workspace again');
      return true;
    },
    [activeWorkspaceData, showToast, workspaces]
  );

  const handleGoogleDriveSignIn = useCallback(async (): Promise<void> => {
    setIsDriveSigningIn(true);
    try {
      const res = await googleDriveSignIn();
      if (res) {
        setDriveToken(res.accessToken);
        setDriveUserEmail(
          res.user.email || res.user.displayName || 'Connected'
        );
        showToast(
          `Connected Google Drive (${res.user.email || res.user.displayName || 'Signed in'})`
        );
      }
    } catch (err) {
      console.error('Google Drive sign-in failed:', err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const msg = err instanceof Error ? err.message : '';
      if (
        code.includes('unauthorized-domain') ||
        msg.includes('unauthorized-domain')
      ) {
        showToast(
          'Add this domain to Firebase Auth Authorized Domains to use Google Drive'
        );
      } else {
        showToast('Google Drive sign-in was cancelled or failed');
      }
    } finally {
      setIsDriveSigningIn(false);
    }
  }, [showToast]);

  const handleGoogleDriveSignOut = useCallback(async (): Promise<void> => {
    try {
      await logoutGoogleDrive();
      setDriveToken(null);
      setDriveUserEmail(null);
      showToast('Disconnected Google Drive');
    } catch {
      setDriveToken(null);
      setDriveUserEmail(null);
    }
  }, [showToast]);

  const ensureValidDriveToken = useCallback(async (): Promise<string | null> => {
    const existing = driveToken || getGoogleDriveAccessToken();
    if (existing) return existing;
    setIsDriveSigningIn(true);
    try {
      const res = await googleDriveSignIn();
      if (res?.accessToken) {
        setDriveToken(res.accessToken);
        setDriveUserEmail(
          res.user.email || res.user.displayName || 'Connected'
        );
        return res.accessToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      setIsDriveSigningIn(false);
    }
  }, [driveToken]);

  const ensureChunkedFileHydrated = useCallback(
    async (
      file: WorkspaceFileItem,
      workspaceIdOverride?: string,
      tokenOverride?: string
    ): Promise<void> => {
      if (!file.isChunked || !file.chunkCount || file.chunkCount <= 0) return;
      const wsId =
        workspaceIdOverride || activeWorkspaceData?.workspace.id || '';
      const tok = tokenOverride || activeToken || '';
      if (!wsId || !tok) return;

      const inflightKey = `${wsId}:${file.id}`;
      const existingPromise = hydratingFilesRef.current.get(inflightKey);
      if (existingPromise) {
        return existingPromise;
      }

      const taskPromise = (async () => {
        try {
          // Verify whether server already holds the binary
          const headRes = await fetch(
            `/api/workspaces/${wsId}/files/${file.id}/content`,
            {
              method: 'HEAD',
              headers: {
                Authorization: `Bearer ${tok}`,
              },
            }
          );
          if (headRes.ok) {
            return;
          }

          const blob = await downloadFileChunksFromFirestore(
            wsId,
            file.id,
            file.chunkCount || 0,
            file.mimeType
          );
          if (!blob) return;
          if (blob.size > 3.5 * 1024 * 1024) {
            return;
          }

          const formData = new FormData();
          formData.append(
            'file',
            new File([blob], file.name, {
              type: file.mimeType || 'application/octet-stream',
            })
          );

          const hydrateRes = await fetch(
            `/api/workspaces/${wsId}/files/${file.id}/hydrate`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${tok}`,
              },
              body: formData,
            }
          );

          if (hydrateRes.ok) {
            setActiveWorkspaceData((prev) =>
              prev && prev.workspace.id === wsId
                ? {
                    ...prev,
                    files: prev.files.map((fi) =>
                      fi.id === file.id ? { ...fi, hasLocalBinary: true } : fi
                    ),
                  }
                : prev
            );
          }
        } catch (err) {
          console.warn('Chunked file hydration skipped:', err);
        } finally {
          hydratingFilesRef.current.delete(inflightKey);
        }
      })();

      hydratingFilesRef.current.set(inflightKey, taskPromise);
      return taskPromise;
    },
    [activeToken, activeWorkspaceData?.workspace.id]
  );

  // Sync a workspace snapshot from server to Firestore
  const syncWorkspaceToCloud = useCallback(
    async (workspaceId: string, token: string) => {
      try {
        const res = await fetch(
          `/api/workspaces/${workspaceId}/cloud-backup`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (data?.cloudBackup) {
          await saveCloudWorkspaceBackup(
            data.cloudBackup as CloudWorkspaceBackup
          );
        }
      } catch (err) {
        console.error('Failed to sync workspace snapshot to cloud:', err);
      }
    },
    []
  );

  const hasRestoredFromCloudRef = useRef<boolean>(false);

  const fetchWorkspacesList = useCallback(async () => {
    setIsLoadingHub(true);
    try {
      // On first load, ask the server to hydrate authoritatively from Firestore after cold starts
      if (!hasRestoredFromCloudRef.current) {
        try {
          const restoreRes = await fetch('/api/cloud-sync/restore', {
            method: 'POST',
          });
          if (restoreRes.ok) {
            hasRestoredFromCloudRef.current = true;
          }
        } catch (cloudErr) {
          console.error('Cloud workspace restore skipped:', cloudErr);
        }
      }

      const res = await fetch('/api/workspaces');
      if (!res.ok) throw new Error('Failed to load workspaces');
      const data = await res.json();
      setWorkspaces(Array.isArray(data.workspaces) ? data.workspaces : []);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingHub(false);
    }
  }, []);

  useEffect(() => {
    fetchWorkspacesList();
  }, [fetchWorkspacesList]);

  // Load full workspace payload once unlocked with a valid Bearer token
  const loadUnlockedWorkspace = useCallback(
    async (workspaceId: string, token: string) => {
      const res = await fetch(`/api/workspaces/${workspaceId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) {
        throw new Error('Could not open workspace');
      }
      const payload: WorkspaceFullPayload = await res.json();

      let shouldPushMergedStateToCloud = false;

      // Check per-workspace localStorage backup if server tasks are pristine after a container restart
      try {
        const wsStorageKey = payload.workspace.isDefault
          ? STORAGE_KEY
          : `${STORAGE_KEY}_${workspaceId}`;
        const localRaw =
          localStorage.getItem(wsStorageKey) ||
          (payload.workspace.isDefault
            ? localStorage.getItem(STORAGE_KEY)
            : null);
        if (localRaw) {
          const localTasks = JSON.parse(localRaw);
          if (Array.isArray(localTasks) && localTasks.length > 0) {
            const dbIsPristine =
              payload.tasks.length > 0 &&
              payload.tasks.every(
                (t) =>
                  t.status === 'To Do' &&
                  !t.notes &&
                  t.subtasks.every((s) => !s.done)
              );
            const localHasProgress = localTasks.some(
              (t: ProjectTask) =>
                t.status !== 'To Do' ||
                Boolean(t.notes) ||
                t.subtasks?.some((s) => s.done)
            );
            if (dbIsPristine && localHasProgress) {
              payload.tasks = localTasks;
              const putRes = await fetch(
                `/api/workspaces/${workspaceId}/tasks`,
                {
                  method: 'PUT',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({ tasks: localTasks }),
                }
              );
              if (putRes.ok) {
                const putData = await putRes.json();
                if (putData?.cloudBackup) {
                  await saveCloudWorkspaceBackup(putData.cloudBackup);
                }
              }
            }
          }
        }
      } catch {
        // ignore localStorage merge errors
      }

      // Re-hydrate any Local or missing-binary files from Browser IndexedDB Vault after a container sleep/restart
      try {
        const vaultedFiles = await getWorkspaceFilesFromBrowserVault(workspaceId);
        if (vaultedFiles.length > 0) {
          const existingById = new Map(payload.files.map((f) => [f.id, f]));
          const vaultFilesToRestore = vaultedFiles.filter((vf) => {
            const existing = existingById.get(vf.id);
            if (!existing) return true;
            return !existing.hasLocalBinary && existing.storageMode !== 'drive';
          });
          for (const vf of vaultFilesToRestore) {
            try {
              const existing = existingById.get(vf.id);
              const formData = new FormData();
              const targetFolderId =
                existing !== undefined ? existing.folderId : vf.folderId;
              const targetStorageMode =
                existing?.storageMode === 'cloud' || existing?.storageMode === 'local'
                  ? existing.storageMode
                  : vf.storageMode || 'local';
              const reconstructedFile = new File([vf.blob], existing?.name || vf.name, {
                type: vf.mimeType || 'application/octet-stream',
              });

              let upRes: Response;
              if (reconstructedFile.size > 3.5 * 1024 * 1024) {
                upRes = await fetch(
                  `/api/workspaces/${workspaceId}/files/register-metadata`,
                  {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      folderId: targetFolderId,
                      storageMode: targetStorageMode,
                      files: [
                        {
                          id: vf.id,
                          name: existing?.name || vf.name,
                          mimeType: vf.mimeType || 'application/octet-stream',
                          size: reconstructedFile.size,
                        },
                      ],
                    }),
                  }
                );
              } else {
                const formData = new FormData();
                if (targetFolderId) {
                  formData.append('folderId', targetFolderId);
                }
                formData.append('storageMode', targetStorageMode);
                formData.append('preservedIds', JSON.stringify([vf.id]));
                formData.append('files', reconstructedFile);

                upRes = await fetch(
                  `/api/workspaces/${workspaceId}/files/upload`,
                  {
                    method: 'POST',
                    headers: {
                      Authorization: `Bearer ${token}`,
                    },
                    body: formData,
                  }
                );
              }
              if (upRes.ok) {
                const upData = await upRes.json();
                if (Array.isArray(upData.files)) {
                  for (const restoredFile of upData.files as WorkspaceFileItem[]) {
                    const idx = payload.files.findIndex(
                      (pf) => pf.id === restoredFile.id
                    );
                    if (idx >= 0) {
                      payload.files[idx] = restoredFile;
                    } else {
                      payload.files.push(restoredFile);
                    }
                    existingById.set(restoredFile.id, restoredFile);
                    if (restoredFile.isChunked) {
                      try {
                        await uploadFileChunksToFirestore(
                          workspaceId,
                          restoredFile.id,
                          reconstructedFile
                        );
                      } catch {
                        // ignore chunk repair failure
                      }
                    }
                  }
                  shouldPushMergedStateToCloud = true;
                }
              }
            } catch {
              // ignore single file re-hydration error
            }
          }
        }
      } catch {
        // ignore IndexedDB re-hydration error
      }

      // Only push to Firestore on unlock when local IndexedDB files were restored
      // (never overwrite Firestore with empty local state after a container restart)
      if (shouldPushMergedStateToCloud) {
        await syncWorkspaceToCloud(workspaceId, token);
      }

      // Reassemble any missing chunked cloud files in the background
      const missingChunkedFiles = payload.files.filter(
        (fi) => fi.isChunked && fi.chunkCount && !fi.hasLocalBinary
      );
      if (missingChunkedFiles.length > 0) {
        void Promise.allSettled(
          missingChunkedFiles.map((fi) =>
            ensureChunkedFileHydrated(fi, workspaceId, token)
          )
        );
      }

      // Load or initialize custom phases for this workspace
      try {
        const rawPhases = localStorage.getItem(
          `${PHASES_STORAGE_PREFIX}${workspaceId}`
        );
        let loadedPhases: string[] = [];
        if (rawPhases) {
          const parsed = JSON.parse(rawPhases);
          if (Array.isArray(parsed)) {
            loadedPhases = parsed.filter(
              (p): p is string => typeof p === 'string' && p.trim().length > 0
            );
          }
        }
        if (loadedPhases.length === 0) {
          loadedPhases = payload.workspace.isDefault
            ? [...PHASES]
            : [...DEFAULT_CUSTOM_PHASES];
        }
        // Also merge any phases present on existing tasks
        payload.tasks.forEach((t) => {
          if (t.phase && t.phase.trim() && !loadedPhases.includes(t.phase.trim())) {
            loadedPhases.push(t.phase.trim());
          }
        });
        setCustomPhases(loadedPhases);
      } catch {
        setCustomPhases(
          payload.workspace.isDefault ? [...PHASES] : [...DEFAULT_CUSTOM_PHASES]
        );
      }

      setActiveToken(token);
      setActiveWorkspaceData(payload);
      setSelectedFolderId(payload.folders[0]?.id || null);
    },
    [ensureChunkedFileHydrated, syncWorkspaceToCloud]
  );

  // Handle Unlock or First-Run Password Claim
  const handleUnlockWorkspaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockTarget) return;
    setUnlockError(null);
    setIsUnlockSubmitting(true);

    try {
      const endpoint = unlockTarget.requiresPasswordSetup
        ? `/api/workspaces/${unlockTarget.id}/claim-password`
        : `/api/workspaces/${unlockTarget.id}/unlock`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: unlockPassword }),
      });

      const data = await res.json();
      if (!res.ok) {
        setUnlockError(data.error || 'Failed to unlock workspace.');
        return;
      }

      if (data?.cloudBackup) {
        try {
          await saveCloudWorkspaceBackup(
            data.cloudBackup as CloudWorkspaceBackup
          );
        } catch {
          // non-fatal
        }
      }

      await loadUnlockedWorkspace(unlockTarget.id, data.token);
      setUnlockTarget(null);
      setUnlockPassword('');
      fetchWorkspacesList();
      showToast(`Unlocked "${unlockTarget.name}"`);
    } catch (err) {
      setUnlockError(
        err instanceof Error ? err.message : 'Unable to unlock workspace'
      );
    } finally {
      setIsUnlockSubmitting(false);
    }
  };

  // Handle Create New Workspace (Fresh Start!)
  const handleCreateWorkspaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!createName.trim()) {
      setCreateError('Workspace Name is required.');
      return;
    }
    if (!createPassword || createPassword.length < 3) {
      setCreateError('Workspace Password (min 3 characters) is required.');
      return;
    }

    // If user typed a member name in memberInput but didn't click "Add Member", include it automatically
    const pendingName = memberInput.trim();
    const membersToSend = [...createMembers];
    if (
      pendingName &&
      !membersToSend.some(
        (m) => m.name.toLowerCase() === pendingName.toLowerCase()
      )
    ) {
      membersToSend.push({ name: pendingName, color: memberColorInput });
    }

    setIsCreatingSubmitting(true);
    try {
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: createName.trim(),
          description: createDesc.trim(),
          color: createColor,
          password: createPassword,
          members: membersToSend,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error || 'Failed to create workspace.');
        return;
      }

      if (data?.cloudBackup) {
        try {
          await saveCloudWorkspaceBackup(
            data.cloudBackup as CloudWorkspaceBackup
          );
        } catch (cloudErr) {
          console.error('Failed to backup new workspace to cloud:', cloudErr);
        }
      }

      setIsCreateWsOpen(false);
      setCreateName('');
      setCreateDesc('');
      setCreateColor('indigo');
      setCreatePassword('');
      setCreateMembers([]);
      setMemberInput('');

      await fetchWorkspacesList();
      await loadUnlockedWorkspace(data.workspaceId, data.token);
      showToast('Created fresh workspace');
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Error creating workspace'
      );
    } finally {
      setIsCreatingSubmitting(false);
    }
  };

  const handleAddCreateMemberChip = () => {
    const val = memberInput.trim();
    if (!val) return;
    if (
      !createMembers.some((m) => m.name.toLowerCase() === val.toLowerCase())
    ) {
      const nextList = [...createMembers, { name: val, color: memberColorInput }];
      setCreateMembers(nextList);
      setMemberColorInput(
        WORKSPACE_COLOR_KEYS[nextList.length % WORKSPACE_COLOR_KEYS.length]
      );
    }
    setMemberInput('');
  };

  // Persist custom phases to localStorage for the active workspace
  const handleCustomPhasesChange = useCallback(
    (nextPhases: string[]) => {
      setCustomPhases(nextPhases);
      if (!activeWorkspaceData) return;
      try {
        localStorage.setItem(
          `${PHASES_STORAGE_PREFIX}${activeWorkspaceData.workspace.id}`,
          JSON.stringify(nextPhases)
        );
      } catch {
        // ignore storage errors
      }
    },
    [activeWorkspaceData]
  );

  // Open Workspace Settings & Customization Modal
  const handleOpenWorkspaceSettings = () => {
    if (!activeWorkspaceData) return;
    setSettingsName(activeWorkspaceData.workspace.name);
    setSettingsDesc(activeWorkspaceData.workspace.description || '');
    setSettingsColor(
      (activeWorkspaceData.workspace.color as WorkspaceColorKey) || 'indigo'
    );
    setSettingsCurrentPassword('');
    setSettingsNewPassword('');
    setSettingsError(null);
    setEditingPhaseIndex(null);
    setEditingPhaseValue('');
    setNewPhaseInput('');
    setIsSettingsModalOpen(true);
  };

  const handleSaveWorkspaceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceData || !activeToken) return;
    if (!settingsName.trim()) {
      setSettingsError('Workspace name cannot be empty.');
      return;
    }
    if (settingsNewPassword && settingsNewPassword.length < 3) {
      setSettingsError('New password must be at least 3 characters.');
      return;
    }

    setIsSettingsSubmitting(true);
    setSettingsError(null);
    try {
      const wsId = activeWorkspaceData.workspace.id;
      const res = await fetch(`/api/workspaces/${wsId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({
          name: settingsName.trim(),
          description: settingsDesc.trim(),
          color: settingsColor,
          members: activeWorkspaceData.members,
          currentPassword: settingsCurrentPassword || undefined,
          newPassword: settingsNewPassword || undefined,
        }),
      });
      if (handleIfSessionExpired(res)) return;
      const data = await res.json();
      if (!res.ok) {
        setSettingsError(data.error || 'Could not update workspace settings.');
        return;
      }

      setActiveWorkspaceData((prev) =>
        prev
          ? {
              ...prev,
              workspace: {
                ...prev.workspace,
                name: data.workspace.name,
                description: data.workspace.description,
                color: data.workspace.color,
                updatedAt: data.workspace.updatedAt,
              },
              members: Array.isArray(data.members)
                ? data.members
                : prev.members,
            }
          : null
      );

      if (data?.cloudBackup) {
        try {
          await saveCloudWorkspaceBackup(
            data.cloudBackup as CloudWorkspaceBackup
          );
        } catch (cloudErr) {
          console.warn('Cloud backup after settings save skipped:', cloudErr);
        }
      }

      fetchWorkspacesList();
      setIsSettingsModalOpen(false);
      setSettingsCurrentPassword('');
      setSettingsNewPassword('');
      showToast(
        data.passwordChanged
          ? 'Updated workspace settings & password'
          : 'Updated workspace settings'
      );
    } catch (err) {
      setSettingsError(
        err instanceof Error ? err.message : 'Error updating workspace settings'
      );
    } finally {
      setIsSettingsSubmitting(false);
    }
  };

  const handleOpenDeleteWorkspaceModal = (target: {
    id: string;
    name: string;
  }) => {
    setDeleteTarget(target);
    setDeletePassword('');
    setDeleteError(null);
  };

  const handleDeleteWorkspaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    if (!deletePassword) {
      setDeleteError(
        'Please enter the workspace password to confirm deletion.'
      );
      return;
    }

    setIsDeleteSubmitting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/workspaces/${deleteTarget.id}/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteError(data.error || 'Failed to delete workspace.');
        return;
      }

      const deletedId = deleteTarget.id;
      const deletedName = deleteTarget.name;
      setDeleteTarget(null);
      setDeletePassword('');

      try {
        await deleteCloudWorkspaceBackup(deletedId);
      } catch (cloudDelErr) {
        console.error('Failed to remove workspace from cloud:', cloudDelErr);
      }

      if (
        activeWorkspaceData &&
        activeWorkspaceData.workspace.id === deletedId
      ) {
        setActiveToken(null);
        setActiveWorkspaceData(null);
        setActiveNote(null);
        setPreviewFile(null);
        setSelectedFolderId(null);
      }

      await fetchWorkspacesList();
      showToast(`Deleted workspace "${deletedName}"`);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Error deleting workspace'
      );
    } finally {
      setIsDeleteSubmitting(false);
    }
  };

  // Save tasks inside active workspace
  const handleTasksChange = async (nextTasks: ProjectTask[]) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;
    setActiveWorkspaceData((prev) =>
      prev ? { ...prev, tasks: nextTasks } : null
    );

    try {
      const wsStorageKey = activeWorkspaceData.workspace.isDefault
        ? STORAGE_KEY
        : `${STORAGE_KEY}_${wsId}`;
      localStorage.setItem(wsStorageKey, JSON.stringify(nextTasks));
      if (activeWorkspaceData.workspace.isDefault) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextTasks));
      }
    } catch {
      // ignore storage errors
    }

    try {
      const res = await fetch(`/api/workspaces/${wsId}/tasks`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({ tasks: nextTasks }),
      });
      if (handleIfSessionExpired(res)) return;
      if (res.ok) {
        const data = await res.json();
        if (data?.cloudBackup) {
          await saveCloudWorkspaceBackup(
            data.cloudBackup as CloudWorkspaceBackup
          );
        }
      }
    } catch (err) {
      console.error('Failed to persist tasks to DB:', err);
    }
  };

  // Folder Operations
  const handleCreateFolder = async (
    name: string,
    parentId: string | null
  ) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;
    const res = await fetch(`/api/workspaces/${wsId}/folders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`,
      },
      body: JSON.stringify({ name, parentId }),
    });
    if (handleIfSessionExpired(res)) return;
    if (res.ok) {
      const data = await res.json();
      setActiveWorkspaceData((prev) =>
        prev ? { ...prev, folders: [...prev.folders, data.folder] } : null
      );
      setSelectedFolderId(data.folder.id);
      if (data?.cloudBackup) {
        await saveCloudWorkspaceBackup(
          data.cloudBackup as CloudWorkspaceBackup
        );
      } else {
        await syncWorkspaceToCloud(wsId, activeToken);
      }
      showToast(`Created folder "${name}"`);
    }
  };

  const handleRenameOrMoveFolder = async (
    folderId: string,
    name: string,
    parentId: string | null
  ) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;
    const res = await fetch(`/api/workspaces/${wsId}/folders/${folderId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`,
      },
      body: JSON.stringify({ name, parentId }),
    });
    if (handleIfSessionExpired(res)) return;
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Could not update folder');
      return;
    }
    setActiveWorkspaceData((prev) =>
      prev
        ? {
            ...prev,
            folders: prev.folders.map((f) =>
              f.id === folderId
                ? {
                    ...f,
                    name: data.folder.name,
                    parentId: data.folder.parentId,
                  }
                : f
            ),
          }
        : null
    );
    if (data?.cloudBackup) {
      await saveCloudWorkspaceBackup(data.cloudBackup as CloudWorkspaceBackup);
    } else {
      await syncWorkspaceToCloud(wsId, activeToken);
    }
    showToast('Updated folder');
  };

  const handleDeleteFolder = async (folderId: string) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;
    const res = await fetch(`/api/workspaces/${wsId}/folders/${folderId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${activeToken}`,
      },
    });
    if (handleIfSessionExpired(res)) return;
    if (res.ok) {
      const data = await res.json();
      const deletedSet = new Set<string>(data.deletedFolderIds || [folderId]);
      const deletedChunkedFiles = activeWorkspaceData.files.filter(
        (fi) => fi.folderId && deletedSet.has(fi.folderId) && fi.isChunked && fi.chunkCount
      );
      setActiveWorkspaceData((prev) =>
        prev
          ? {
              ...prev,
              folders: prev.folders.filter((f) => !deletedSet.has(f.id)),
              files: prev.files.filter(
                (fi) => !fi.folderId || !deletedSet.has(fi.folderId)
              ),
              notes: prev.notes.filter(
                (n) => !n.folderId || !deletedSet.has(n.folderId)
              ),
            }
          : null
      );
      if (selectedFolderId && deletedSet.has(selectedFolderId)) {
        setSelectedFolderId(null);
      }
      for (const df of deletedChunkedFiles) {
        try {
          await deleteFileChunksFromFirestore(wsId, df.id, df.chunkCount || 0);
        } catch {
          // ignore chunk cleanup error
        }
      }
      if (data?.cloudBackup) {
        await saveCloudWorkspaceBackup(
          data.cloudBackup as CloudWorkspaceBackup
        );
      } else {
        await syncWorkspaceToCloud(wsId, activeToken);
      }
      showToast('Deleted folder');
    }
  };

  // Note Operations
  const handleCreateNote = async (
    title: string,
    folderId: string | null
  ) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;
    const res = await fetch(`/api/workspaces/${wsId}/notes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`,
      },
      body: JSON.stringify({
        title,
        folderId,
        content: `# ${title}\n\nWrite your workspace notes, SQL snippets, or documentation here.`,
      }),
    });
    if (handleIfSessionExpired(res)) return;
    if (res.ok) {
      const data = await res.json();
      setActiveWorkspaceData((prev) =>
        prev ? { ...prev, notes: [data.note, ...prev.notes] } : null
      );
      setActiveNote(data.note);
      if (data?.cloudBackup) {
        await saveCloudWorkspaceBackup(
          data.cloudBackup as CloudWorkspaceBackup
        );
      } else {
        await syncWorkspaceToCloud(wsId, activeToken);
      }
      showToast('Created new note');
    }
  };

  const handleSaveNote = async (
    noteId: string,
    title: string,
    content: string,
    folderId: string | null
  ) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;
    const res = await fetch(`/api/workspaces/${wsId}/notes/${noteId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`,
      },
      body: JSON.stringify({ title, content, folderId }),
    });
    if (handleIfSessionExpired(res)) return;
    if (res.ok) {
      const data = await res.json();
      setActiveWorkspaceData((prev) =>
        prev
          ? {
              ...prev,
              notes: prev.notes.map((n) => (n.id === noteId ? data.note : n)),
            }
          : null
      );
      if (data?.cloudBackup) {
        await saveCloudWorkspaceBackup(
          data.cloudBackup as CloudWorkspaceBackup
        );
      } else {
        await syncWorkspaceToCloud(wsId, activeToken);
      }
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;
    const res = await fetch(`/api/workspaces/${wsId}/notes/${noteId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${activeToken}`,
      },
    });
    if (handleIfSessionExpired(res)) return;
    if (res.ok) {
      const data = await res.json();
      setActiveWorkspaceData((prev) =>
        prev
          ? {
              ...prev,
              notes: prev.notes.filter((n) => n.id !== noteId),
            }
          : null
      );
      if (data?.cloudBackup) {
        await saveCloudWorkspaceBackup(
          data.cloudBackup as CloudWorkspaceBackup
        );
      } else {
        await syncWorkspaceToCloud(wsId, activeToken);
      }
      showToast('Deleted note');
    }
  };

  // Universal File Upload (Cloud <= 10 MB chunked, Google Drive, or Local)
  const handleUploadFiles = async (
    fileList: FileList | File[],
    targetFolderId: string | null,
    storageMode: FileStorageMode = 'cloud'
  ) => {
    if (!activeWorkspaceData || !activeToken) return;
    const filesArray = Array.from(fileList);
    if (filesArray.length === 0) return;

    const wsId = activeWorkspaceData.workspace.id;
    const wsName = activeWorkspaceData.workspace.name;
    setUploadErrorBanner(null);

    if (storageMode === 'cloud') {
      const oversized = filesArray.filter(
        (f) => f.size > CLOUD_CHUNKED_FILE_MAX_BYTES
      );
      if (oversized.length > 0) {
        const firstName = oversized[0].name;
        setUploadErrorBanner({
          message:
            oversized.length === 1
              ? `"${firstName}" exceeds the 10 MB Cloud Storage limit. Upload it to Google Drive (no 10 MB cap) or save as Local instead.`
              : `${oversized.length} files exceed the 10 MB Cloud Storage limit (including "${firstName}"). Upload to Google Drive or save as Local instead.`,
          oversizedFiles: filesArray,
          targetFolderId,
        });
        showToast('File exceeds 10 MB Cloud limit');
        return;
      }
    }

    setIsUploadingFiles(true);
    setUploadProgressLabel(null);
    setUploadProgressPercent(null);

    try {
      if (storageMode === 'drive') {
        let tokenToUse = await ensureValidDriveToken();
        if (!tokenToUse) {
          showToast('Sign in with Google to upload to Google Drive');
          return;
        }

        const registeredFiles: WorkspaceFileItem[] = [];
        let latestBackup: CloudWorkspaceBackup | null = null;

        for (let idx = 0; idx < filesArray.length; idx++) {
          const sourceFile = filesArray[idx];
          setUploadProgressLabel(
            `Uploading "${sourceFile.name}" (${idx + 1}/${filesArray.length}) to Google Drive...`
          );
          setUploadProgressPercent(5);

          let driveResult;
          try {
            driveResult = await uploadFileToGoogleDrive(
              tokenToUse,
              sourceFile,
              wsName,
              (pct) => setUploadProgressPercent(pct)
            );
          } catch (driveErr) {
            if (
              driveErr instanceof Error &&
              driveErr.message === 'DRIVE_AUTH_EXPIRED'
            ) {
              const refreshed = await googleDriveSignIn();
              if (!refreshed?.accessToken) {
                throw new Error('Google Drive authorization expired.');
              }
              tokenToUse = refreshed.accessToken;
              setDriveToken(tokenToUse);
              setDriveUserEmail(
                refreshed.user.email || refreshed.user.displayName || 'Connected'
              );
              driveResult = await uploadFileToGoogleDrive(
                tokenToUse,
                sourceFile,
                wsName,
                (pct) => setUploadProgressPercent(pct)
              );
            } else {
              throw driveErr;
            }
          }

          const regRes = await fetch(
            `/api/workspaces/${wsId}/files/register-drive`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${activeToken}`,
              },
              body: JSON.stringify({
                name: driveResult.name,
                mimeType: driveResult.mimeType,
                size: driveResult.size,
                folderId: targetFolderId,
                driveFileId: driveResult.driveFileId,
                driveFolderId: driveResult.driveFolderId,
                driveWebViewLink: driveResult.webViewLink,
                driveDownloadLink: driveResult.webContentLink,
              }),
            }
          );

          if (!regRes.ok) {
            const regErr = await regRes.json().catch(() => ({}));
            throw new Error(
              regErr.error || 'Failed to register Google Drive file.'
            );
          }

          const regData = await regRes.json();
          if (regData?.file) {
            registeredFiles.push(regData.file as WorkspaceFileItem);
          }
          if (regData?.cloudBackup) {
            latestBackup = regData.cloudBackup as CloudWorkspaceBackup;
          }
        }

        if (registeredFiles.length > 0) {
          setActiveWorkspaceData((prev) =>
            prev
              ? {
                  ...prev,
                  files: [...prev.files, ...registeredFiles],
                }
              : null
          );
        }

        if (latestBackup) {
          await saveCloudWorkspaceBackup(latestBackup);
        } else {
          await syncWorkspaceToCloud(wsId, activeToken);
        }

        showToast(
          `Uploaded ${registeredFiles.length} ${
            registeredFiles.length === 1 ? 'file' : 'files'
          } to Google Drive (KitPlan - ${wsName})`
        );
        return;
      }

      // 'cloud' or 'local' upload
      setUploadProgressLabel(
        `Uploading ${filesArray.length} ${
          filesArray.length === 1 ? 'file' : 'files'
        }...`
      );
      setUploadProgressPercent(15);

      const relativePaths = filesArray.map(
        (f) =>
          (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
          ''
      );
      const totalUploadBytes = filesArray.reduce(
        (sum, f) => sum + (f.size || 0),
        0
      );

      const registerMetadataOnly = async () => {
        return fetch(`/api/workspaces/${wsId}/files/register-metadata`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify({
            folderId: targetFolderId,
            storageMode,
            files: filesArray.map((f, idx) => ({
              name: f.name,
              mimeType: f.type || 'application/octet-stream',
              size: f.size || 0,
              relativePath: relativePaths[idx] || '',
            })),
          }),
        });
      };

      let res: Response;
      if (totalUploadBytes > 3.5 * 1024 * 1024) {
        res = await registerMetadataOnly();
      } else {
        const formData = new FormData();
        if (targetFolderId) {
          formData.append('folderId', targetFolderId);
        }
        formData.append('storageMode', storageMode);
        filesArray.forEach((f) => {
          formData.append('files', f);
        });
        formData.append('relativePaths', JSON.stringify(relativePaths));

        res = await fetch(`/api/workspaces/${wsId}/files/upload`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${activeToken}`,
          },
          body: formData,
        });

        if (res.status === 413) {
          res = await registerMetadataOnly();
        }
      }

      if (handleIfSessionExpired(res)) return;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUploadErrorBanner({
          message: data.error || 'File upload failed.',
          targetFolderId,
        });
        showToast(data.error || 'File upload failed');
        return;
      }

      const uploadedItems: WorkspaceFileItem[] = Array.isArray(data.files)
        ? data.files
        : [];
      await saveUploadedFilesToBrowserVault(wsId, uploadedItems, filesArray);

      setActiveWorkspaceData((prev) =>
        prev
          ? {
              ...prev,
              folders: [...prev.folders, ...(data.folders || [])],
              files: [...prev.files, ...uploadedItems],
            }
          : null
      );

      // CRITICAL: Save workspace document FIRST so Firestore chunk rules can verify exists(workspace)
      if (data?.cloudBackup) {
        await saveCloudWorkspaceBackup(data.cloudBackup as CloudWorkspaceBackup);
      } else {
        await syncWorkspaceToCloud(wsId, activeToken);
      }

      // Upload binary chunks to Firestore for any chunked Cloud files (> 64 KB up to 10 MB)
      const chunkedItems = uploadedItems.filter((item) => item.isChunked);
      for (let i = 0; i < chunkedItems.length; i++) {
        const uploadedItem = chunkedItems[i];
        const uploadedIdx = uploadedItems.findIndex(
          (item) => item.id === uploadedItem.id
        );
        const sourceFile =
          filesArray[uploadedIdx] ||
          filesArray.find(
            (f) => f.name === uploadedItem.name && f.size === uploadedItem.size
          );
        if (!sourceFile) continue;

        setUploadProgressLabel(
          `Syncing "${uploadedItem.name}" chunks to Cloud (${i + 1}/${chunkedItems.length})...`
        );
        await uploadFileChunksToFirestore(
          wsId,
          uploadedItem.id,
          sourceFile,
          (completed, total) => {
            setUploadProgressPercent(Math.round((completed / total) * 100));
          }
        );
      }

      if (storageMode === 'local') {
        showToast(
          `Saved ${filesArray.length} ${
            filesArray.length === 1 ? 'file' : 'files'
          } as Local`
        );
      } else if (chunkedItems.length > 0) {
        showToast(
          `Synced ${filesArray.length} ${
            filesArray.length === 1 ? 'file' : 'files'
          } to Cloud Storage (${chunkedItems[0].chunkCount || 1} chunks)`
        );
      } else {
        showToast(
          `Synced ${filesArray.length} ${
            filesArray.length === 1 ? 'file' : 'files'
          } to Cloud Storage`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'File upload failed.';
      setUploadErrorBanner({ message: msg, targetFolderId });
      showToast(msg);
    } finally {
      setIsUploadingFiles(false);
      setUploadProgressLabel(null);
      setUploadProgressPercent(null);
    }
  };

  const performWorkspaceFileDelete = async (
    file: WorkspaceFileItem,
    deleteFromGoogleDrive: boolean
  ) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;

    if (deleteFromGoogleDrive && file.driveFileId) {
      let tokenToUse = await ensureValidDriveToken();
      if (!tokenToUse) {
        showToast('Sign in with Google to delete the file from Google Drive');
        return;
      }
      try {
        await deleteGoogleDriveFile(tokenToUse, file.driveFileId);
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
          const refreshed = await googleDriveSignIn();
          if (!refreshed?.accessToken) {
            showToast('Google Drive authorization required');
            return;
          }
          tokenToUse = refreshed.accessToken;
          setDriveToken(tokenToUse);
          await deleteGoogleDriveFile(tokenToUse, file.driveFileId);
        } else {
          showToast(
            err instanceof Error
              ? err.message
              : 'Failed to delete from Google Drive'
          );
          return;
        }
      }
    }

    const res = await fetch(`/api/workspaces/${wsId}/files/${file.id}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${activeToken}`,
      },
    });
    if (handleIfSessionExpired(res)) return;
    if (res.ok) {
      const data = await res.json();
      await removeFileFromBrowserVault(file.id);

      if (file.isChunked && file.chunkCount && file.chunkCount > 0) {
        try {
          await deleteFileChunksFromFirestore(wsId, file.id, file.chunkCount);
        } catch (chunkDelErr) {
          console.warn('Firestore chunk cleanup skipped:', chunkDelErr);
        }
      }

      setActiveWorkspaceData((prev) =>
        prev
          ? {
              ...prev,
              files: prev.files.filter((fi) => fi.id !== file.id),
            }
          : null
      );
      setPreviewFile((prev) => (prev?.id === file.id ? null : prev));

      if (data?.cloudBackup) {
        try {
          await saveCloudWorkspaceBackup(
            data.cloudBackup as CloudWorkspaceBackup
          );
        } catch (cloudErr) {
          console.warn('Cloud backup after file delete skipped:', cloudErr);
        }
      } else {
        syncWorkspaceToCloud(wsId, activeToken);
      }
      showToast(
        deleteFromGoogleDrive
          ? `Deleted "${file.name}" from Google Drive & KitPlan`
          : file.storageMode === 'drive'
            ? `Removed Google Drive link "${file.name}" from KitPlan`
            : 'Deleted file'
      );
    }
  };

  const handleRenameOrMoveFile = async (
    fileId: string,
    name: string,
    folderId: string | null,
    storageMode?: FileStorageMode
  ) => {
    if (!activeWorkspaceData || !activeToken) return;
    const wsId = activeWorkspaceData.workspace.id;
    const wsName = activeWorkspaceData.workspace.name;
    const existingFile = activeWorkspaceData.files.find((f) => f.id === fileId);
    const currentMode: FileStorageMode = existingFile?.storageMode || 'cloud';
    const isModeChanging =
      Boolean(storageMode) && Boolean(existingFile) && storageMode !== currentMode;

    try {
      // Transitioning FROM Google Drive TO Cloud or Local
      if (isModeChanging && existingFile && currentMode === 'drive') {
        if (
          storageMode === 'cloud' &&
          existingFile.size > CLOUD_CHUNKED_FILE_MAX_BYTES
        ) {
          showToast(
            `"${existingFile.name}" exceeds the 10 MB Cloud Storage limit. Keep on Google Drive or save as Local.`
          );
          return;
        }
        if (!existingFile.driveFileId) {
          showToast('Missing Google Drive file reference.');
          return;
        }
        const tokenToUse = await ensureValidDriveToken();
        if (!tokenToUse) {
          showToast('Sign in with Google to copy this file from Google Drive');
          return;
        }
        const blob = await downloadGoogleDriveFileBlob(
          tokenToUse,
          existingFile.driveFileId
        );
        const transferFile = new File([blob], name, {
          type: existingFile.mimeType || 'application/octet-stream',
        });
        await handleUploadFiles([transferFile], folderId, storageMode);
        await performWorkspaceFileDelete(existingFile, false);
        return;
      }

      // Transitioning FROM Cloud/Local TO Google Drive
      if (isModeChanging && existingFile && storageMode === 'drive') {
        const tokenToUse = await ensureValidDriveToken();
        if (!tokenToUse) {
          showToast('Sign in with Google to move this file to Google Drive');
          return;
        }
        if (existingFile.isChunked) {
          await ensureChunkedFileHydrated(existingFile);
        }
        const contentRes = await fetch(
          `/api/workspaces/${wsId}/files/${fileId}/content`,
          {
            headers: {
              Authorization: `Bearer ${activeToken}`,
            },
          }
        );
        if (handleIfSessionExpired(contentRes)) return;
        if (!contentRes.ok) {
          showToast('Could not read file binary to upload to Google Drive');
          return;
        }
        const blob = await contentRes.blob();
        const driveFile = new File([blob], name, {
          type: existingFile.mimeType || 'application/octet-stream',
        });

        setIsUploadingFiles(true);
        setUploadProgressLabel(`Moving "${name}" to Google Drive...`);
        setUploadProgressPercent(10);

        let driveResult;
        try {
          driveResult = await uploadFileToGoogleDrive(
            tokenToUse,
            driveFile,
            wsName,
            (pct) => setUploadProgressPercent(pct)
          );
        } finally {
          setIsUploadingFiles(false);
          setUploadProgressLabel(null);
          setUploadProgressPercent(null);
        }

        const patchRes = await fetch(`/api/workspaces/${wsId}/files/${fileId}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify({
            name,
            folderId,
            storageMode: 'drive',
            driveFileId: driveResult.driveFileId,
            driveFolderId: driveResult.driveFolderId,
            driveWebViewLink: driveResult.webViewLink,
            driveDownloadLink: driveResult.webContentLink,
          }),
        });
        if (handleIfSessionExpired(patchRes)) return;
        const patchData = await patchRes.json();
        if (!patchRes.ok) {
          showToast(patchData.error || 'Could not update file');
          return;
        }

        if (existingFile.isChunked && existingFile.chunkCount) {
          try {
            await deleteFileChunksFromFirestore(
              wsId,
              fileId,
              existingFile.chunkCount
            );
          } catch {
            // ignore chunk cleanup errors
          }
        }

        setActiveWorkspaceData((prev) =>
          prev
            ? {
                ...prev,
                files: prev.files.map((fi) =>
                  fi.id === fileId ? patchData.file : fi
                ),
              }
            : null
        );
        await removeFileFromBrowserVault(fileId);
        if (patchData?.cloudBackup) {
          await saveCloudWorkspaceBackup(
            patchData.cloudBackup as CloudWorkspaceBackup
          );
        }
        showToast(`Moved "${name}" to Google Drive`);
        return;
      }

      // Standard rename / move / Local <-> Cloud switch
      const res = await fetch(`/api/workspaces/${wsId}/files/${fileId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({
          name,
          folderId,
          ...(storageMode ? { storageMode } : {}),
        }),
      });
      if (handleIfSessionExpired(res)) return;
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update file');
        return;
      }

      setActiveWorkspaceData((prev) =>
        prev
          ? {
              ...prev,
              files: prev.files.map((fi) => (fi.id === fileId ? data.file : fi)),
            }
          : null
      );
      await updateFileMetaInBrowserVault(fileId, {
        name: data.file.name,
        folderId: data.file.folderId,
        storageMode: data.file.storageMode,
      });

      if (data?.cloudBackup) {
        await saveCloudWorkspaceBackup(
          data.cloudBackup as CloudWorkspaceBackup
        );
      } else {
        await syncWorkspaceToCloud(wsId, activeToken);
      }

      // If switched from Local -> Cloud and needs chunking, upload chunks now
      if (
        isModeChanging &&
        storageMode === 'cloud' &&
        data.file.isChunked &&
        existingFile
      ) {
        const contentRes = await fetch(
          `/api/workspaces/${wsId}/files/${fileId}/content`,
          {
            headers: {
              Authorization: `Bearer ${activeToken}`,
            },
          }
        );
        if (contentRes.ok) {
          const blob = await contentRes.blob();
          setIsUploadingFiles(true);
          setUploadProgressLabel(`Syncing "${name}" chunks to Cloud...`);
          try {
            await uploadFileChunksToFirestore(
              wsId,
              fileId,
              blob,
              (completed, total) => {
                setUploadProgressPercent(Math.round((completed / total) * 100));
              }
            );
          } finally {
            setIsUploadingFiles(false);
            setUploadProgressLabel(null);
            setUploadProgressPercent(null);
          }
        }
      } else if (
        isModeChanging &&
        storageMode === 'local' &&
        existingFile?.isChunked &&
        existingFile?.chunkCount
      ) {
        try {
          await deleteFileChunksFromFirestore(
            wsId,
            fileId,
            existingFile.chunkCount
          );
        } catch {
          // ignore cleanup error
        }
      }

      if (storageMode) {
        showToast(
          `Switched "${data.file.name}" to ${
            data.file.storageMode === 'drive'
              ? 'Google Drive'
              : data.file.isCloudBacked
                ? 'Cloud Storage'
                : 'Local'
          }`
        );
      } else {
        const targetFolderName =
          folderId === null
            ? 'Workspace Root'
            : activeWorkspaceData.folders.find((f) => f.id === folderId)
                ?.name || 'folder';
        showToast(`File saved in ${targetFolderName}`);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not update file'
      );
    }
  };

  const handleDeleteFile = async (file: WorkspaceFileItem) => {
    if (!activeWorkspaceData || !activeToken) return;
    if (file.storageMode === 'drive') {
      setDriveDeleteTarget(file);
      return;
    }
    await performWorkspaceFileDelete(file, false);
  };

  const handleDownloadFile = async (file: WorkspaceFileItem) => {
    if (!activeWorkspaceData || !activeToken) return;
    try {
      if (file.storageMode === 'drive') {
        const tok = driveToken || getGoogleDriveAccessToken();
        if (tok && file.driveFileId) {
          const blob = await downloadGoogleDriveFileBlob(tok, file.driveFileId);
          triggerBlobDownload(blob, file.name);
          showToast(`Downloaded "${file.name}" from Google Drive`);
          return;
        }
        const url = file.driveDownloadLink || file.driveWebViewLink;
        if (url) {
          const a = document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          showToast(`Opened "${file.name}" in Google Drive`);
          return;
        }
        throw new Error('Missing Google Drive link');
      }

      let blob: Blob | null = await getFileBlobFromBrowserVault(file.id);

      if (!blob && file.isChunked && file.chunkCount && file.chunkCount > 0) {
        blob = await downloadFileChunksFromFirestore(
          activeWorkspaceData.workspace.id,
          file.id,
          file.chunkCount,
          file.mimeType
        );
      }

      if (!blob) {
        if (file.isChunked) {
          await ensureChunkedFileHydrated(file);
        }

        const res = await fetch(
          `/api/workspaces/${activeWorkspaceData.workspace.id}/files/${file.id}/content?download=1`,
          {
            headers: {
              Authorization: `Bearer ${activeToken}`,
            },
          }
        );
        if (handleIfSessionExpired(res)) return;
        if (!res.ok) throw new Error('Download failed');
        blob = await res.blob();
      }

      triggerBlobDownload(blob, file.name);
      showToast(`Downloaded "${file.name}"`);
    } catch {
      showToast('Could not download file');
    }
  };

  const handleExportZip = async (folderId: string | null) => {
    if (!activeWorkspaceData || !activeToken) return;
    try {
      const query = folderId ? `?folderId=${encodeURIComponent(folderId)}` : '';
      const res = await fetch(
        `/api/workspaces/${activeWorkspaceData.workspace.id}/export-zip${query}`,
        {
          headers: {
            Authorization: `Bearer ${activeToken}`,
          },
        }
      );
      if (handleIfSessionExpired(res)) return;
      if (!res.ok) throw new Error('ZIP export failed');
      const blob = await res.blob();
      const folderName = folderId
        ? activeWorkspaceData.folders.find((f) => f.id === folderId)?.name ||
          'folder'
        : activeWorkspaceData.workspace.name;
      const zipFilename = `${folderName
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .toLowerCase()}-kitplan.zip`;
      triggerBlobDownload(blob, zipFilename);
      showToast(
        folderId
          ? `Downloaded folder "${folderName}" (.ZIP)`
          : 'Exported workspace .ZIP archive'
      );
    } catch {
      showToast('Failed to export .ZIP');
    }
  };

  const handleAddWorkspaceMember = async (
    name: string,
    role: string,
    color?: string
  ) => {
    if (!activeWorkspaceData || !activeToken) return;
    const res = await fetch(
      `/api/workspaces/${activeWorkspaceData.workspace.id}/members`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({ name, role, color }),
      }
    );
    if (handleIfSessionExpired(res)) return;
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to add member');
    }
    setActiveWorkspaceData((prev) =>
      prev ? { ...prev, members: data.members } : null
    );
    if (data?.cloudBackup) {
      await saveCloudWorkspaceBackup(data.cloudBackup as CloudWorkspaceBackup);
    } else {
      syncWorkspaceToCloud(activeWorkspaceData.workspace.id, activeToken);
    }
    fetchWorkspacesList();
    showToast(`Added member "${name}"`);
  };

  const handleUpdateWorkspaceMember = async (
    memberId: string,
    updates: { name?: string; role?: string; color?: string }
  ) => {
    if (!activeWorkspaceData || !activeToken) return;

    const currentMember = activeWorkspaceData.members.find(
      (m) =>
        m.id === memberId ||
        m.name.toLowerCase() === memberId.toLowerCase()
    );
    const currentName = currentMember?.name || memberId;

    // Optimistic UI update so member badge color changes immediately
    setActiveWorkspaceData((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId || m.name.toLowerCase() === currentName.toLowerCase()
            ? {
                ...m,
                ...(updates.name ? { name: updates.name } : {}),
                ...(updates.role ? { role: updates.role } : {}),
                ...(updates.color ? { color: updates.color } : {}),
              }
            : m
        ),
      };
    });

    try {
      const res = await fetch(
        `/api/workspaces/${activeWorkspaceData.workspace.id}/members/${encodeURIComponent(memberId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify({ ...updates, currentName }),
        }
      );
      if (handleIfSessionExpired(res)) return;
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update member');
        return;
      }
      setActiveWorkspaceData((prev) =>
        prev
          ? {
              ...prev,
              members: data.members,
              tasks: Array.isArray(data.tasks) ? data.tasks : prev.tasks,
            }
          : null
      );
      if (data?.cloudBackup) {
        try {
          await saveCloudWorkspaceBackup(
            data.cloudBackup as CloudWorkspaceBackup
          );
        } catch (cloudErr) {
          console.warn('Cloud backup after member update skipped:', cloudErr);
        }
      } else {
        syncWorkspaceToCloud(activeWorkspaceData.workspace.id, activeToken);
      }
      fetchWorkspacesList();
      showToast(
        updates.color
          ? `Updated ${currentName}'s color to ${getColorPalette(updates.color).label}`
          : 'Updated member customization'
      );
    } catch (err) {
      console.error('Failed to update workspace member:', err);
      showToast('Could not save member update to server');
    }
  };

  const handleRemoveWorkspaceMember = async (memberId: string) => {
    if (!activeWorkspaceData || !activeToken) return;
    const res = await fetch(
      `/api/workspaces/${activeWorkspaceData.workspace.id}/members/${memberId}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${activeToken}`,
        },
      }
    );
    if (handleIfSessionExpired(res)) return;
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Cannot remove member');
      return;
    }
    setActiveWorkspaceData((prev) =>
      prev
        ? {
            ...prev,
            members: data.members,
            tasks: Array.isArray(data.tasks) ? data.tasks : prev.tasks,
          }
        : null
    );
    if (data?.cloudBackup) {
      await saveCloudWorkspaceBackup(data.cloudBackup as CloudWorkspaceBackup);
    } else {
      syncWorkspaceToCloud(activeWorkspaceData.workspace.id, activeToken);
    }
    fetchWorkspacesList();
    showToast('Removed member from workspace');
  };

  const handleLockAndExitWorkspace = () => {
    setActiveToken(null);
    setActiveWorkspaceData(null);
    setActiveNote(null);
    setPreviewFile(null);
    setIsSettingsModalOpen(false);
    fetchWorkspacesList();
    showToast('Workspace locked');
  };

  const filteredHubWorkspaces = useMemo(() => {
    const q = hubSearch.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter(
      (ws) =>
        ws.name.toLowerCase().includes(q) ||
        ws.description.toLowerCase().includes(q) ||
        ws.members.some((m) => m.member_name.toLowerCase().includes(q))
    );
  }, [workspaces, hubSearch]);

  // ============================================================================
  // RENDER: INSIDE AN UNLOCKED WORKSPACE (Project Planner + Sidebar Explorer)
  // ============================================================================
  if (activeWorkspaceData && activeToken) {
    const activeWsPalette = getColorPalette(
      activeWorkspaceData.workspace.color
    );

    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col transition-colors duration-200">
        {/* Top KitPlan Workspace Bar */}
        <div className="bg-slate-900 text-slate-100 border-b border-slate-800 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleLockAndExitWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition cursor-pointer whitespace-nowrap"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M10 19l-7-7m0 0l7-7m-7 7h18"
                />
              </svg>
              <span>KitPlan Hub</span>
            </button>

            <span className="text-slate-600" aria-hidden="true">
              /
            </span>

            <div className="flex items-center gap-2 text-xs font-semibold">
              <span
                className={`w-2.5 h-2.5 rounded-full ${activeWsPalette.dotClass} shrink-0`}
              />
              <span className="truncate max-w-[220px] sm:max-w-md">
                {activeWorkspaceData.workspace.name}
              </span>
              <span className="text-slate-400 font-normal hidden sm:inline">
                · Unlocked Session
              </span>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed((prev) => !prev)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition cursor-pointer whitespace-nowrap"
            >
              {isSidebarCollapsed ? 'Show Files & Notes' : 'Hide Files Sidebar'}
            </button>

            <button
              type="button"
              onClick={handleOpenWorkspaceSettings}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 border border-slate-700 transition cursor-pointer whitespace-nowrap"
              title="Edit Workspace Name, Description, Theme Colors & Password"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                />
              </svg>
              <span>Customize &amp; Settings</span>
            </button>

            <button
              type="button"
              onClick={() =>
                handleCreateNote('New Workspace Note', selectedFolderId)
              }
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition cursor-pointer whitespace-nowrap"
            >
              + Note Editor
            </button>

            <button
              type="button"
              onClick={() => handleExportZip(null)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${activeWsPalette.primaryBtnClass}`}
            >
              Export Workspace .ZIP
            </button>

            <button
              type="button"
              onClick={handleLockAndExitWorkspace}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              Lock Workspace
            </button>

            <button
              type="button"
              onClick={() =>
                handleOpenDeleteWorkspaceModal({
                  id: activeWorkspaceData.workspace.id,
                  name: activeWorkspaceData.workspace.name,
                })
              }
              className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              Delete Workspace
            </button>
          </div>
        </div>

        {/* Workspace Body: Collapsible File/Folder/Note Explorer + Team Project Planner */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 p-3 sm:p-4 gap-4 max-w-[1600px] w-full mx-auto">
          {!isSidebarCollapsed && (
            <WorkspaceSidebarExplorer
              workspaceId={activeWorkspaceData.workspace.id}
              workspaceName={activeWorkspaceData.workspace.name}
              workspaceColor={activeWorkspaceData.workspace.color}
              folders={activeWorkspaceData.folders}
              files={activeWorkspaceData.files}
              notes={activeWorkspaceData.notes}
              members={activeWorkspaceData.members}
              selectedFolderId={selectedFolderId}
              onSelectFolder={setSelectedFolderId}
              onOpenNote={(note) => setActiveNote(note)}
              onPreviewFile={(file) => setPreviewFile(file)}
              onCreateFolder={handleCreateFolder}
              onRenameOrMoveFolder={handleRenameOrMoveFolder}
              onDeleteFolder={handleDeleteFolder}
              onCreateNote={(folderId) =>
                handleCreateNote('New Workspace Note', folderId)
              }
              onMoveNote={async (note, targetFolderId) => {
                await handleSaveNote(
                  note.id,
                  note.title,
                  note.content,
                  targetFolderId
                );
              }}
              onDeleteNote={handleDeleteNote}
              onUploadFiles={handleUploadFiles}
              onRenameOrMoveFile={handleRenameOrMoveFile}
              onDeleteFile={handleDeleteFile}
              onDownloadFile={handleDownloadFile}
              onDownloadFolderZip={(folderId) => handleExportZip(folderId)}
              onDownloadWorkspaceZip={() => handleExportZip(null)}
              onAddMember={handleAddWorkspaceMember}
              onUpdateMember={handleUpdateWorkspaceMember}
              onRemoveMember={handleRemoveWorkspaceMember}
              onOpenWorkspaceSettings={handleOpenWorkspaceSettings}
              uploading={isUploadingFiles}
              driveUserEmail={driveUserEmail}
              isDriveConnected={Boolean(driveToken)}
              isDriveSigningIn={isDriveSigningIn}
              onGoogleDriveSignIn={handleGoogleDriveSignIn}
              onGoogleDriveSignOut={handleGoogleDriveSignOut}
              uploadProgressLabel={uploadProgressLabel}
              uploadProgressPercent={uploadProgressPercent}
              uploadErrorBanner={uploadErrorBanner}
              onDismissUploadError={() => setUploadErrorBanner(null)}
              onRetryUploadWithMode={async (filesToUpload, folderId, mode) => {
                setUploadErrorBanner(null);
                await handleUploadFiles(filesToUpload, folderId, mode);
              }}
            />
          )}

          {/* Team Project Planner */}
          <ExistingTeamPlanner
            workspaceId={activeWorkspaceData.workspace.id}
            workspaceName={activeWorkspaceData.workspace.name}
            workspaceDescription={activeWorkspaceData.workspace.description}
            workspaceColor={activeWorkspaceData.workspace.color}
            isDefaultWorkspace={activeWorkspaceData.workspace.isDefault}
            tasks={activeWorkspaceData.tasks || []}
            onTasksChange={handleTasksChange}
            workspaceMembers={activeWorkspaceData.members}
            onUpdateWorkspaceMember={handleUpdateWorkspaceMember}
            customPhases={customPhases}
            onCustomPhasesChange={handleCustomPhasesChange}
            onOpenWorkspaceSettings={handleOpenWorkspaceSettings}
            isDark={isDark}
            onToggleDark={() => setIsDark((prev) => !prev)}
            onShowToast={showToast}
          />
        </div>

        {/* Workspace Settings & Customization Modal */}
        {isSettingsModalOpen && (
          <div
            className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
            onClick={() => setIsSettingsModalOpen(false)}
          >
            <div
              className="kp-animate-modal-card w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sticky top-0 z-10 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-3.5 h-3.5 rounded-full ${getColorPalette(settingsColor).swatchClass}`}
                  />
                  <h3 className="text-base font-bold">
                    Customize Workspace &amp; Security Settings
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettingsModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  aria-label="Close Settings Modal"
                >
                  ✕
                </button>
              </div>

              <form
                onSubmit={handleSaveWorkspaceSettings}
                className="p-6 space-y-6"
              >
                {/* Section 1: Workspace Name & Description */}
                <div className="space-y-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    1. Workspace Identity
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                      Workspace Name
                    </label>
                    <input
                      type="text"
                      required
                      value={settingsName}
                      onChange={(e) => setSettingsName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                      Workspace Description
                    </label>
                    <textarea
                      rows={2}
                      value={settingsDesc}
                      onChange={(e) => setSettingsDesc(e.target.value)}
                      placeholder="Describe the project goals or workspace scope..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Section 2: Workspace Theme & Preview Color */}
                <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    2. Workspace Theme &amp; Preview Color
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {WORKSPACE_COLOR_KEYS.map((cKey) => {
                      const pal = COLOR_PALETTES[cKey];
                      const active = settingsColor === cKey;
                      return (
                        <button
                          key={cKey}
                          type="button"
                          onClick={() => setSettingsColor(cKey)}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                            active
                              ? `${pal.ringClass} bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white`
                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full ${pal.swatchClass} shrink-0`}
                          />
                          <span>{pal.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section 3: Member Color Customization */}
                <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      3. Member Badge Colors
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Click any swatch to update immediately
                    </span>
                  </div>
                  <div className="space-y-2">
                    {activeWorkspaceData.members.map((m) => {
                      const mPal = getColorPalette(m.color);
                      return (
                        <div
                          key={m.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`w-7 h-7 rounded-lg ${mPal.avatarClass} text-xs font-bold flex items-center justify-center`}
                            >
                              {getMemberInitials(m.name)}
                            </span>
                            <div>
                              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                {m.name}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {m.role}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {WORKSPACE_COLOR_KEYS.map((cKey) => {
                              const pal = COLOR_PALETTES[cKey];
                              const isSelected = (m.color || 'indigo') === cKey;
                              return (
                                <button
                                  key={cKey}
                                  type="button"
                                  onClick={() =>
                                    handleUpdateWorkspaceMember(m.id || m.name, {
                                      color: cKey,
                                    })
                                  }
                                  className={`w-6 h-6 rounded-full ${pal.swatchClass} transition-transform flex items-center justify-center cursor-pointer ${
                                    isSelected
                                      ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-950 scale-110'
                                      : 'opacity-70 hover:opacity-100 hover:scale-105'
                                  }`}
                                  title={`Set ${m.name} to ${pal.label}`}
                                  aria-label={`Set ${m.name} to ${pal.label}`}
                                >
                                  {isSelected && (
                                    <span className="text-[10px] text-white font-bold leading-none">
                                      ✓
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Section 4: Manage Project Phases (Rename, Reorder, Add, Delete) */}
                <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      4. Manage Project Phases
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Rename, reorder, or add custom phases
                    </span>
                  </div>

                  <div className="space-y-2">
                    {customPhases.map((phaseName, idx) => {
                      const isEditingThisPhase = editingPhaseIndex === idx;
                      const taskCountInPhase = (
                        activeWorkspaceData.tasks || []
                      ).filter((t) => t.phase === phaseName).length;

                      return (
                        <div
                          key={`${phaseName}-${idx}`}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                        >
                          {isEditingThisPhase ? (
                            <div className="flex items-center gap-2 flex-1">
                              <input
                                type="text"
                                value={editingPhaseValue}
                                onChange={(e) =>
                                  setEditingPhaseValue(e.target.value)
                                }
                                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const clean = editingPhaseValue.trim();
                                  if (!clean) return;
                                  const oldName = customPhases[idx];
                                  const nextPhases = customPhases.map((p, i) =>
                                    i === idx ? clean : p
                                  );
                                  handleCustomPhasesChange(nextPhases);
                                  setEditingPhaseIndex(null);
                                  if (oldName && oldName !== clean) {
                                    const updatedTasks = (
                                      activeWorkspaceData.tasks || []
                                    ).map((t) =>
                                      t.phase === oldName
                                        ? { ...t, phase: clean }
                                        : t
                                    );
                                    await handleTasksChange(updatedTasks);
                                    showToast(
                                      `Renamed phase to "${clean}"`
                                    );
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPhaseIndex(null)}
                                className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-medium cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                  {phaseName}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {taskCountInPhase}{' '}
                                  {taskCountInPhase === 1 ? 'task' : 'tasks'}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => {
                                    if (idx === 0) return;
                                    const next = [...customPhases];
                                    const temp = next[idx - 1];
                                    next[idx - 1] = next[idx];
                                    next[idx] = temp;
                                    handleCustomPhasesChange(next);
                                  }}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 disabled:opacity-30 cursor-pointer"
                                  title="Move phase up"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === customPhases.length - 1}
                                  onClick={() => {
                                    if (idx >= customPhases.length - 1) return;
                                    const next = [...customPhases];
                                    const temp = next[idx + 1];
                                    next[idx + 1] = next[idx];
                                    next[idx] = temp;
                                    handleCustomPhasesChange(next);
                                  }}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 disabled:opacity-30 cursor-pointer"
                                  title="Move phase down"
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPhaseIndex(idx);
                                    setEditingPhaseValue(phaseName);
                                  }}
                                  className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold text-indigo-600 dark:text-indigo-400 cursor-pointer"
                                  title="Rename Phase"
                                >
                                  Rename
                                </button>
                                {customPhases.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const nextPhases = customPhases.filter(
                                        (_, i) => i !== idx
                                      );
                                      const fallbackPhase =
                                        nextPhases[0] || 'Phase 1 - Planning';
                                      handleCustomPhasesChange(nextPhases);
                                      if (taskCountInPhase > 0) {
                                        const updatedTasks = (
                                          activeWorkspaceData.tasks || []
                                        ).map((t) =>
                                          t.phase === phaseName
                                            ? { ...t, phase: fallbackPhase }
                                            : t
                                        );
                                        await handleTasksChange(updatedTasks);
                                      }
                                      showToast(
                                        `Removed phase "${phaseName}"`
                                      );
                                    }}
                                    className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 cursor-pointer"
                                    title="Delete Phase"
                                  >
                                    ✕
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newPhaseInput}
                      onChange={(e) => setNewPhaseInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = newPhaseInput.trim();
                          if (!clean || customPhases.includes(clean)) return;
                          handleCustomPhasesChange([...customPhases, clean]);
                          setNewPhaseInput('');
                          showToast(`Added phase "${clean}"`);
                        }
                      }}
                      placeholder="Add new phase (e.g., Phase 4 - Deployment & QA)..."
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newPhaseInput.trim();
                        if (!clean || customPhases.includes(clean)) return;
                        handleCustomPhasesChange([...customPhases, clean]);
                        setNewPhaseInput('');
                        showToast(`Added phase "${clean}"`);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      + Add Phase
                    </button>
                  </div>
                </div>

                {/* Section 5: Change Workspace Password */}
                <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    5. Change Workspace Password (Optional)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Current Password
                      </label>
                      <input
                        type="password"
                        value={settingsCurrentPassword}
                        onChange={(e) =>
                          setSettingsCurrentPassword(e.target.value)
                        }
                        placeholder="Required if changing password"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        New Password
                      </label>
                      <input
                        type="password"
                        value={settingsNewPassword}
                        onChange={(e) => setSettingsNewPassword(e.target.value)}
                        placeholder="Leave blank to keep current"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {settingsError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {settingsError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsSettingsModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSettingsSubmitting}
                    className={`px-5 py-2 rounded-xl text-sm font-semibold shadow-sm transition cursor-pointer disabled:opacity-50 ${getColorPalette(settingsColor).primaryBtnClass}`}
                  >
                    {isSettingsSubmitting ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Built-In Markdown Note Editor Modal */}
        {activeNote && (
          <BuiltInNoteEditorModal
            note={activeNote}
            folders={activeWorkspaceData.folders}
            onClose={() => setActiveNote(null)}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />
        )}

        {/* Universal In-App File Preview Modal */}
        {previewFile && (
          <UniversalFilePreviewModal
            workspaceId={activeWorkspaceData.workspace.id}
            token={activeToken}
            file={previewFile}
            folders={activeWorkspaceData.folders}
            driveToken={driveToken}
            onEnsureHydrated={(f) => ensureChunkedFileHydrated(f)}
            onClose={() => setPreviewFile(null)}
            onDownload={handleDownloadFile}
            onDelete={handleDeleteFile}
          />
        )}

        {/* Google Drive Delete Confirmation Modal */}
        {driveDeleteTarget && (
          <div
            className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
            onClick={() => !isDeletingDriveFile && setDriveDeleteTarget(null)}
          >
            <div
              className="kp-animate-modal-card w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Delete Google Drive File
                </h3>
                <button
                  type="button"
                  disabled={isDeletingDriveFile}
                  onClick={() => setDriveDeleteTarget(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  aria-label="Close Google Drive Delete Confirmation"
                >
                  ✕
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="text-sm font-semibold text-slate-900 dark:text-white break-words">
                  {driveDeleteTarget.name}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Choose whether to remove only the shared link from KitPlan or permanently delete the file from your Google Drive as well.
                </p>
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isDeletingDriveFile}
                    onClick={async () => {
                      const target = driveDeleteTarget;
                      setIsDeletingDriveFile(true);
                      try {
                        await performWorkspaceFileDelete(target, true);
                        setDriveDeleteTarget(null);
                      } finally {
                        setIsDeletingDriveFile(false);
                      }
                    }}
                    className="w-full px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer"
                  >
                    {isDeletingDriveFile
                      ? 'Deleting...'
                      : 'Delete from Google Drive & KitPlan'}
                  </button>
                  <button
                    type="button"
                    disabled={isDeletingDriveFile}
                    onClick={async () => {
                      const target = driveDeleteTarget;
                      setIsDeletingDriveFile(true);
                      try {
                        await performWorkspaceFileDelete(target, false);
                        setDriveDeleteTarget(null);
                      } finally {
                        setIsDeletingDriveFile(false);
                      }
                    }}
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100 text-xs font-semibold transition cursor-pointer"
                  >
                    Remove Link from KitPlan Only (Keep in Drive)
                  </button>
                  <button
                    type="button"
                    disabled={isDeletingDriveFile}
                    onClick={() => setDriveDeleteTarget(null)}
                    className="w-full px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Delete Workspace (Password Required) Modal */}
        {deleteTarget && (
          <div
            className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
            onClick={() => setDeleteTarget(null)}
          >
            <div
              className="kp-animate-modal-card w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                    />
                  </svg>
                  <h3 className="text-base font-bold">Delete Workspace</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  aria-label="Close Delete Workspace Modal"
                >
                  ✕
                </button>
              </div>

              <form
                onSubmit={handleDeleteWorkspaceSubmit}
                className="p-6 space-y-4"
              >
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {deleteTarget.name}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Enter the password for this workspace to permanently delete
                    it along with all its tasks, folders, notes, and uploaded
                    files.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Workspace Password (Required)
                  </label>
                  <input
                    type="password"
                    autoFocus
                    required
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="Enter workspace password to confirm deletion..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>

                {deleteError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {deleteError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isDeleteSubmitting}
                    className="px-5 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white shadow-sm transition cursor-pointer"
                  >
                    {isDeleteSubmitting ? 'Deleting...' : 'Confirm & Delete'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Toast Notification */}
        <div
          className={`fixed bottom-5 right-5 z-50 transform transition-all duration-200 px-4 py-3 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium shadow-xl flex items-center gap-2 ${
            toastMessage
              ? 'translate-y-0 opacity-100'
              : 'translate-y-12 opacity-0 pointer-events-none'
          }`}
        >
          <span>{toastMessage}</span>
        </div>
      </div>
    );
  }

  // ============================================================================
  // RENDER: KITPLAN HOMEPAGE (WORKSPACE HUB)
  // ============================================================================
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors duration-200 flex flex-col">
      {/* Top Bar Contract: 3 Zones (Brand, Nav Links, Primary Action) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            KitPlan
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#workspaces"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Workspaces
            </a>
            {isLocalhost && (
              <button
                type="button"
                onClick={() => setIsSetupGuideOpen(true)}
                className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Database &amp; Storage Architecture
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? 'Light Theme' : 'Dark Theme'}
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setIsCreateWsOpen(true);
              }}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-500 shadow-sm shadow-indigo-600/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              + Create Workspace
            </button>
          </div>
        </div>
      </header>

      {/* Main KitPlan Hub Content */}
      <main
        id="top"
        className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8"
      >
        {/* Hero Overview Banner */}
        <section className="kp-animate-fade-up rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Collaborative Engineering &amp; Document Workspaces
            </div>
            <h1
              className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              KitPlan Workspace Hub
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
              KitPlan is a full-stack collaborative workspace hub and team
              project planner. Teams can create and unlock password-protected
              workspaces, customize workspace and member colors, track
              multi-phase tasks across Checklist, Kanban Board, and Workflow
              Roadmap views, drag files between nested folders, write
              live-preview Markdown notes, and export workspaces as .ZIP
              archives.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setIsCreateWsOpen(true);
              }}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow-sm transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              + Create New Workspace
            </button>
            {isLocalhost && (
              <button
                type="button"
                onClick={() => setIsSetupGuideOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                Schema &amp; Local Setup Guide
              </button>
            )}
          </div>
        </section>

        {/* Search & Layout Controls */}
        <section id="workspaces" className="kp-animate-fade-up space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                All Workspaces ({filteredHubWorkspaces.length})
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Select any workspace below to unlock with its password and
                access its project planner, files, and notes.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="relative flex-1 sm:w-64">
                <svg
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M21 21l-4.35-4.35"
                  />
                </svg>
                <input
                  type="text"
                  value={hubSearch}
                  onChange={(e) => setHubSearch(e.target.value)}
                  placeholder="Search workspaces or members..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="inline-flex p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setHubLayout('grid')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    hubLayout === 'grid'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Grid
                </button>
                <button
                  type="button"
                  onClick={() => setHubLayout('list')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    hubLayout === 'list'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  List
                </button>
              </div>
            </div>
          </div>

          {/* Workspaces Grid / List */}
          {isLoadingHub ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-48 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 animate-pulse"
                />
              ))}
            </div>
          ) : filteredHubWorkspaces.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No workspaces match your search query.
              </p>
              <button
                type="button"
                onClick={() => setHubSearch('')}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
              >
                Reset Search
              </button>
            </div>
          ) : (
            <div
              className={
                hubLayout === 'grid'
                  ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5'
                  : 'space-y-3'
              }
            >
              {filteredHubWorkspaces.map((ws, idx) => {
                const wsCardPalette = getColorPalette(ws.color);
                return (
                  <div
                    key={ws.id}
                    style={{ animationDelay: `${idx * 45}ms` }}
                    onClick={() => {
                      setUnlockTarget(ws);
                      setUnlockPassword('');
                      setUnlockError(null);
                    }}
                    className={`kp-animate-fade-up group rounded-2xl bg-white dark:bg-slate-900 border transition-all duration-200 hover:-translate-y-1 hover:shadow-lg active:scale-[0.99] cursor-pointer overflow-hidden flex flex-col justify-between ${wsCardPalette.borderHoverClass} border-slate-200 dark:border-slate-800`}
                  >
                    {/* Customized Workspace Preview Color Top Bar */}
                    <div
                      className={`h-1.5 w-full bg-gradient-to-r ${wsCardPalette.gradientBarClass}`}
                    />

                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-xl bg-gradient-to-br ${wsCardPalette.headerIconClass} flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-sm transition-transform duration-200 group-hover:scale-105`}
                            >
                              {ws.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <h3
                                className={`text-base font-bold text-slate-900 dark:text-white group-hover:${wsCardPalette.textClass} transition truncate`}
                              >
                                {ws.name}
                              </h3>
                              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <span
                                  className={`w-2 h-2 rounded-full ${wsCardPalette.dotClass}`}
                                />
                                <span className="font-mono tabular-nums">
                                  {ws.memberCount}{' '}
                                  {ws.memberCount === 1 ? 'member' : 'members'}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Lock Indicator + Delete Workspace Action */}
                          <div className="flex items-center gap-2 shrink-0">
                            <div
                              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400"
                              title="Password Protected Workspace"
                            >
                              <svg
                                className="w-4 h-4"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                viewBox="0 0 24 24"
                              >
                                <rect
                                  x="3"
                                  y="11"
                                  width="18"
                                  height="11"
                                  rx="2"
                                  ry="2"
                                />
                                <path d="M7 11V7a5 5 0 0110 0v4" />
                              </svg>
                              <span>
                                {ws.requiresPasswordSetup
                                  ? 'Claim Key'
                                  : 'Locked'}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenDeleteWorkspaceModal({
                                  id: ws.id,
                                  name: ws.name,
                                });
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition cursor-pointer"
                              title="Delete Workspace (Password Required)"
                            >
                              <svg
                                className="w-4 h-4"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                />
                              </svg>
                            </button>
                          </div>
                        </div>

                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                          {ws.description ||
                            'Collaborative KitPlan workspace.'}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                          <div className="flex items-center -space-x-1.5 shrink-0">
                            {ws.members.slice(0, 4).map((m) => {
                              const mPal = getColorPalette(m.color);
                              return (
                                <span
                                  key={m.id}
                                  className={`w-5 h-5 rounded-full ${mPal.avatarClass} text-[9px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-900`}
                                  title={m.member_name}
                                >
                                  {getMemberInitials(m.member_name)}
                                </span>
                              );
                            })}
                          </div>
                          <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                            {ws.members.map((m) => m.member_name).join(', ')}
                          </span>
                        </div>

                        <div className="font-mono tabular-nums shrink-0">
                          {ws.fileCount} files · {ws.noteCount} notes
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Password Unlock / First-Run Claim Modal */}
      {unlockTarget && (
        <div
          className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
          onClick={() => setUnlockTarget(null)}
        >
          <div
            className="kp-animate-modal-card w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`w-3 h-3 rounded-full ${getColorPalette(unlockTarget.color).dotClass}`}
                />
                <h3 className="text-base font-bold">
                  {unlockTarget.requiresPasswordSetup
                    ? 'Set Workspace Password'
                    : 'Unlock Workspace'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setUnlockTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close Unlock Modal"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <form
              onSubmit={handleUnlockWorkspaceSubmit}
              className="p-6 space-y-4"
            >
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {unlockTarget.name}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {unlockTarget.requiresPasswordSetup
                    ? 'First-run security setup: choose a password to protect this workspace (hashed on the server with scrypt).'
                    : 'Enter the workspace password to unlock its project planner, nested folders, files, and notes.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  {unlockTarget.requiresPasswordSetup
                    ? 'Choose Workspace Password'
                    : 'Workspace Password'}
                </label>
                <input
                  type="password"
                  autoFocus
                  required
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  placeholder={
                    unlockTarget.requiresPasswordSetup
                      ? 'Set a password (min 3 characters)...'
                      : 'Enter workspace password...'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {unlockError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400">
                  {unlockError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUnlockTarget(null)}
                  className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUnlockSubmitting}
                  className={`px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50 shadow-sm transition cursor-pointer ${getColorPalette(unlockTarget.color).primaryBtnClass}`}
                >
                  {isUnlockSubmitting
                    ? 'Verifying...'
                    : unlockTarget.requiresPasswordSetup
                      ? 'Save Password & Enter'
                      : 'Unlock & Open'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create New Workspace Modal (Fresh Empty Start + Color Customization) */}
      {isCreateWsOpen && (
        <div
          className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
          onClick={() => setIsCreateWsOpen(false)}
        >
          <div
            className="kp-animate-modal-card w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`w-3 h-3 rounded-full ${getColorPalette(createColor).swatchClass}`}
                />
                <h3 className="text-base font-bold">
                  Create Fresh KitPlan Workspace
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateWsOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close Create Workspace Modal"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <form
              onSubmit={handleCreateWorkspaceSubmit}
              className="p-6 space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Workspace Name (Required)
                </label>
                <input
                  type="text"
                  required
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="e.g., Mobile App Launch Roadmap"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={createDesc}
                  onChange={(e) => setCreateDesc(e.target.value)}
                  placeholder="Describe the project goals or workspace scope..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Workspace Theme &amp; Preview Color
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {WORKSPACE_COLOR_KEYS.map((cKey) => {
                    const pal = COLOR_PALETTES[cKey];
                    const active = createColor === cKey;
                    return (
                      <button
                        key={cKey}
                        type="button"
                        onClick={() => setCreateColor(cKey)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                          active
                            ? `${pal.ringClass} bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white`
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded-full ${pal.swatchClass}`}
                        />
                        <span>{pal.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Workspace Members (Add team members &amp; choose their colors)
                </label>
                <div className="flex flex-wrap gap-2 mb-2">
                  <input
                    type="text"
                    value={memberInput}
                    onChange={(e) => setMemberInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCreateMemberChip();
                      }
                    }}
                    placeholder="Add member name (e.g., Alex, Sophea)..."
                    className="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    {WORKSPACE_COLOR_KEYS.map((cKey) => (
                      <button
                        key={cKey}
                        type="button"
                        onClick={() => setMemberColorInput(cKey)}
                        className={`w-4 h-4 rounded-full ${COLOR_PALETTES[cKey].swatchClass} cursor-pointer transition-transform ${
                          memberColorInput === cKey
                            ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white dark:ring-offset-slate-950 scale-110'
                            : 'opacity-60 hover:opacity-100'
                        }`}
                        title={COLOR_PALETTES[cKey].label}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCreateMemberChip}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${getColorPalette(createColor).primaryBtnClass}`}
                  >
                    Add
                  </button>
                </div>

                {createMembers.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    Starts completely empty with 0 pre-filled tasks. Add your
                    members above (or leave blank to start with an Owner
                    profile).
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {createMembers.map((m) => {
                      const mPal = getColorPalette(m.color);
                      return (
                        <div
                          key={m.name}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-5 h-5 rounded-md ${mPal.avatarClass} text-[10px] font-bold flex items-center justify-center`}
                            >
                              {getMemberInitials(m.name)}
                            </span>
                            <span>{m.name}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {WORKSPACE_COLOR_KEYS.map((cKey) => {
                              const pal = COLOR_PALETTES[cKey];
                              const isSelected = m.color === cKey;
                              return (
                                <button
                                  key={cKey}
                                  type="button"
                                  onClick={() =>
                                    setCreateMembers((prev) =>
                                      prev.map((item) =>
                                        item.name === m.name
                                          ? { ...item, color: cKey }
                                          : item
                                      )
                                    )
                                  }
                                  className={`w-4 h-4 rounded-full ${pal.swatchClass} cursor-pointer transition-transform ${
                                    isSelected
                                      ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white dark:ring-offset-slate-900 scale-110'
                                      : 'opacity-55 hover:opacity-100'
                                  }`}
                                  title={`Change ${m.name} to ${pal.label}`}
                                />
                              );
                            })}
                            <button
                              type="button"
                              onClick={() =>
                                setCreateMembers((prev) =>
                                  prev.filter((item) => item.name !== m.name)
                                )
                              }
                              className="text-slate-400 hover:text-rose-500 cursor-pointer ml-1.5 text-sm leading-none"
                              aria-label={`Remove ${m.name}`}
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Workspace Password (Required to unlock)
                </label>
                <input
                  type="password"
                  required
                  value={createPassword}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  placeholder="Set workspace password (min 3 characters)..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {createError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateWsOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingSubmitting}
                  className={`px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50 shadow-sm transition cursor-pointer ${getColorPalette(createColor).primaryBtnClass}`}
                >
                  {isCreatingSubmitting
                    ? 'Creating...'
                    : 'Create Fresh Workspace'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Database Schema, Object Storage & Local Setup Guide Modal (Localhost Only) */}
      {isLocalhost && isSetupGuideOpen && (
        <div
          className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
          onClick={() => setIsSetupGuideOpen(false)}
        >
          <div
            className="kp-animate-modal-card w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-bold">
                  KitPlan Database Schema, Object Storage &amp; Setup Guide
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Relational SQLite persistence (`data/kitplan.db`) + Server
                  Filesystem Object Storage (`data/storage/`)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSetupGuideOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
              <div>
                <h4 className="font-bold text-slate-900 dark:text-white mb-1">
                  1. Relational Database Schema (SQLite / MySQL / PostgreSQL
                  Compatible)
                </h4>
                <pre className="p-3.5 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto border border-slate-800">
                  <code>{`CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'indigo',
  password_hash TEXT NOT NULL, -- scrypt salt:derivedKey
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE workspace_members (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  member_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Contributor',
  color TEXT NOT NULL DEFAULT 'indigo',
  created_at TEXT NOT NULL
);`}</code>
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Workspace (Password Required) Modal */}
      {deleteTarget && (
        <div
          className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="kp-animate-modal-card w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
                <h3 className="text-base font-bold">Delete Workspace</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close Delete Workspace Modal"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleDeleteWorkspaceSubmit}
              className="p-6 space-y-4"
            >
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {deleteTarget.name}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Enter the password for this workspace to permanently delete it
                  along with all its tasks, folders, notes, and uploaded files.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Workspace Password (Required)
                </label>
                <input
                  type="password"
                  autoFocus
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Enter workspace password to confirm deletion..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              {deleteError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400">
                  {deleteError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDeleteSubmitting}
                  className="px-5 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white shadow-sm transition cursor-pointer"
                >
                  {isDeleteSubmitting ? 'Deleting...' : 'Confirm & Delete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      <div
        className={`fixed bottom-5 right-5 z-50 transform transition-all duration-200 px-4 py-3 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium shadow-xl flex items-center gap-2 ${
          toastMessage
            ? 'translate-y-0 opacity-100'
            : 'translate-y-12 opacity-0 pointer-events-none'
        }`}
      >
        <span>{toastMessage}</span>
      </div>
    </div>
  );
}
