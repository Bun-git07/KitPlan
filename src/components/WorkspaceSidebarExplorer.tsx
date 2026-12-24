import React, { useMemo, useRef, useState } from 'react';
import {
  COLOR_PALETTES,
  getColorPalette,
  getMemberInitials,
  WORKSPACE_COLOR_KEYS,
  WorkspaceColorKey,
} from '../data/plannerData';
import {
  FileStorageMode,
  WorkspaceFileItem,
  WorkspaceFolder,
  WorkspaceMember,
  WorkspaceNoteItem,
} from '../types/kitplan';

interface WorkspaceSidebarExplorerProps {
  workspaceId: string;
  workspaceName: string;
  workspaceColor?: string;
  folders: WorkspaceFolder[];
  files: WorkspaceFileItem[];
  notes: WorkspaceNoteItem[];
  members: WorkspaceMember[];
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;
  onCreateFolder: (name: string, parentId: string | null) => Promise<void>;
  onRenameOrMoveFolder: (
    folderId: string,
    name: string,
    parentId: string | null
  ) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onUploadFiles: (
    fileList: FileList | File[],
    folderId: string | null,
    storageMode?: FileStorageMode
  ) => Promise<void>;
  onRenameOrMoveFile: (
    fileId: string,
    name: string,
    folderId: string | null,
    storageMode?: FileStorageMode
  ) => Promise<void>;
  onDeleteFile: (file: WorkspaceFileItem) => Promise<void>;
  onDownloadFile: (file: WorkspaceFileItem) => void;
  onPreviewFile: (file: WorkspaceFileItem) => void;
  onDownloadFolderZip: (folderId: string, folderName: string) => void;
  onDownloadWorkspaceZip: () => void;
  onOpenNote: (note: WorkspaceNoteItem) => void;
  onCreateNote: (folderId: string | null) => void;
  onMoveNote?: (
    note: WorkspaceNoteItem,
    targetFolderId: string | null
  ) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
  onAddMember: (name: string, role: string, color?: string) => Promise<void>;
  onUpdateMember?: (
    memberId: string,
    updates: { name?: string; role?: string; color?: string }
  ) => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
  onOpenWorkspaceSettings?: () => void;
  uploading: boolean;
  driveUserEmail: string | null;
  isDriveConnected: boolean;
  isDriveSigningIn: boolean;
  onGoogleDriveSignIn: () => Promise<void>;
  onGoogleDriveSignOut: () => Promise<void>;
  uploadProgressLabel: string | null;
  uploadProgressPercent: number | null;
  uploadErrorBanner: {
    message: string;
    oversizedFiles?: File[];
    targetFolderId: string | null;
  } | null;
  onDismissUploadError: () => void;
  onRetryUploadWithMode: (
    files: File[],
    folderId: string | null,
    mode: FileStorageMode
  ) => Promise<void>;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function getFileKindLabel(mimeType: string, filename: string): string {
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.sql')) return 'SQL Script';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'Markdown';
  if (lower.endsWith('.json')) return 'JSON';
  if (lower.endsWith('.csv')) return 'CSV';
  if (lower.endsWith('.zip')) return 'ZIP Archive';
  if (mimeType?.startsWith('image/')) return 'Image';
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'PDF';
  if (mimeType?.startsWith('text/')) return 'Text';
  return 'File';
}

export const WorkspaceSidebarExplorer: React.FC<
  WorkspaceSidebarExplorerProps
> = ({
  workspaceName,
  workspaceColor = 'indigo',
  folders,
  files,
  notes,
  members,
  selectedFolderId,
  onSelectFolder,
  onCreateFolder,
  onRenameOrMoveFolder,
  onDeleteFolder,
  onUploadFiles,
  onRenameOrMoveFile,
  onDeleteFile,
  onDownloadFile,
  onPreviewFile,
  onDownloadFolderZip,
  onDownloadWorkspaceZip,
  onOpenNote,
  onCreateNote,
  onMoveNote,
  onDeleteNote,
  onAddMember,
  onUpdateMember,
  onRemoveMember,
  onOpenWorkspaceSettings,
  uploading,
  driveUserEmail,
  isDriveConnected,
  isDriveSigningIn,
  onGoogleDriveSignIn,
  onGoogleDriveSignOut,
  uploadProgressLabel,
  uploadProgressPercent,
  uploadErrorBanner,
  onDismissUploadError,
  onRetryUploadWithMode,
}) => {
  const wsPalette = getColorPalette(workspaceColor);

  const [activeTab, setActiveTab] = useState<'explorer' | 'members'>(
    'explorer'
  );
  const [expandedFolders, setExpandedFolders] = useState<
    Record<string, boolean>
  >(() => {
    const init: Record<string, boolean> = {};
    folders.forEach((f) => {
      init[f.id] = true;
    });
    return init;
  });

  // New folder creation state
  const [creatingFolderParentId, setCreatingFolderParentId] = useState<
    string | null | undefined
  >(undefined);
  const [newFolderName, setNewFolderName] = useState('');

  // Editing folder state
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editFolderName, setEditFolderName] = useState('');
  const [editFolderParentId, setEditFolderParentId] = useState<string | null>(
    null
  );

  // Editing file state
  const [editingFileId, setEditingFileId] = useState<string | null>(null);
  const [editFileName, setEditFileName] = useState('');
  const [editFileFolderId, setEditFileFolderId] = useState<string | null>(null);
  const [editFileStorageMode, setEditFileStorageMode] =
    useState<FileStorageMode>('cloud');

  // Upload storage mode choice: 'cloud' (Firestore up to 10 MB), 'drive' (Google Drive), or 'local' (Server disk)
  const [uploadStorageMode, setUploadStorageMode] =
    useState<FileStorageMode>('cloud');

  // Drag-and-drop state for external OS file upload
  const [isDraggingOverUpload, setIsDraggingOverUpload] = useState(false);

  // Internal file or note drag-and-drop between folders
  const [draggedFile, setDraggedFile] = useState<{
    id: string;
    name: string;
    folderId: string | null;
  } | null>(null);
  const [draggedNote, setDraggedNote] = useState<WorkspaceNoteItem | null>(
    null
  );
  const [dragOverFolderKey, setDragOverFolderKey] = useState<string | null>(
    null
  );
  const [moveFeedback, setMoveFeedback] = useState<string | null>(null);

  // Search filter inside explorer
  const [searchQuery, setSearchQuery] = useState('');

  // Member management state
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('Contributor');
  const [newMemberColor, setNewMemberColor] = useState<WorkspaceColorKey>(
    () => WORKSPACE_COLOR_KEYS[members.length % WORKSPACE_COLOR_KEYS.length]
  );
  const [memberError, setMemberError] = useState('');

  // Inline delete confirmation state (avoids window.confirm in iframe)
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<
    string | null
  >(null);
  const [confirmDeleteFileId, setConfirmDeleteFileId] = useState<string | null>(
    null
  );
  const [confirmDeleteNoteId, setConfirmDeleteNoteId] = useState<string | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleExpand = (folderId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedFolders((prev) => ({
      ...prev,
      [folderId]: prev[folderId] === undefined ? false : !prev[folderId],
    }));
  };

  // Build folder tree lookup by parentId
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, WorkspaceFolder[]>();
    for (const f of folders) {
      const key = f.parentId || null;
      const arr = map.get(key) || [];
      arr.push(f);
      map.set(key, arr);
    }
    return map;
  }, [folders]);

  const selectedFolder = useMemo(
    () => folders.find((f) => f.id === selectedFolderId) || null,
    [folders, selectedFolderId]
  );

  // Filter files and notes for the currently selected folder (or search across all)
  const q = searchQuery.trim().toLowerCase();

  const filesInSelectedFolder = useMemo(() => {
    if (q) {
      return files.filter((file) => file.name.toLowerCase().includes(q));
    }
    return files.filter((file) => (file.folderId || null) === selectedFolderId);
  }, [files, selectedFolderId, q]);

  const notesInSelectedFolder = useMemo(() => {
    if (q) {
      return notes.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q)
      );
    }
    return notes.filter((n) => (n.folderId || null) === selectedFolderId);
  }, [notes, selectedFolderId, q]);

  const handleStartCreateFolder = (parentId: string | null) => {
    setCreatingFolderParentId(parentId);
    setNewFolderName('');
    if (parentId) {
      setExpandedFolders((prev) => ({ ...prev, [parentId]: true }));
    }
  };

  const handleConfirmCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim() || creatingFolderParentId === undefined) return;
    await onCreateFolder(newFolderName.trim(), creatingFolderParentId);
    setCreatingFolderParentId(undefined);
    setNewFolderName('');
  };

  const handleStartEditFolder = (
    folder: WorkspaceFolder,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    setEditingFolderId(folder.id);
    setEditFolderName(folder.name);
    setEditFolderParentId(folder.parentId);
  };

  const handleSaveEditFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFolderId || !editFolderName.trim()) return;
    await onRenameOrMoveFolder(
      editingFolderId,
      editFolderName.trim(),
      editFolderParentId
    );
    setEditingFolderId(null);
  };

  const handleStartEditFile = (file: WorkspaceFileItem) => {
    setEditingFileId(file.id);
    setEditFileName(file.name);
    setEditFileFolderId(file.folderId);
    setEditFileStorageMode(
      file.storageMode === 'drive'
        ? 'drive'
        : file.storageMode === 'cloud' || file.isCloudBacked
          ? 'cloud'
          : 'local'
    );
  };

  const handleSaveEditFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFileId || !editFileName.trim()) return;
    await onRenameOrMoveFile(
      editingFileId,
      editFileName.trim(),
      editFileFolderId,
      editFileStorageMode
    );
    setEditingFileId(null);
  };

  // Internal file & note drag handlers
  const handleFileDragStart = (
    e: React.DragEvent,
    file: WorkspaceFileItem
  ) => {
    const payload = {
      id: file.id,
      name: file.name,
      folderId: file.folderId || null,
    };
    e.dataTransfer.setData(
      'application/x-kitplan-file',
      JSON.stringify(payload)
    );
    e.dataTransfer.setData('text/plain', file.name);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedFile(payload);
  };

  const handleFileDragEnd = () => {
    setDraggedFile(null);
    setDragOverFolderKey(null);
  };

  const handleNoteDragStart = (
    e: React.DragEvent,
    note: WorkspaceNoteItem
  ) => {
    e.dataTransfer.setData(
      'application/x-kitplan-note',
      JSON.stringify(note)
    );
    e.dataTransfer.setData('text/plain', note.title);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedNote(note);
  };

  const handleNoteDragEnd = () => {
    setDraggedNote(null);
    setDragOverFolderKey(null);
  };

  const isInternalItemDrag = (e: React.DragEvent): boolean => {
    return (
      Boolean(draggedFile) ||
      Boolean(draggedNote) ||
      e.dataTransfer.types.includes('application/x-kitplan-file') ||
      e.dataTransfer.types.includes('application/x-kitplan-note')
    );
  };

  const handleFolderDragOver = (
    e: React.DragEvent,
    targetFolderId: string | null
  ) => {
    if (!isInternalItemDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const key = targetFolderId === null ? '__ROOT__' : targetFolderId;
    if (dragOverFolderKey !== key) {
      setDragOverFolderKey(key);
    }
  };

  const handleFolderDragLeave = (
    e: React.DragEvent,
    targetFolderId: string | null
  ) => {
    e.stopPropagation();
    const key = targetFolderId === null ? '__ROOT__' : targetFolderId;
    if (dragOverFolderKey === key) {
      setDragOverFolderKey(null);
    }
  };

  const handleFolderDrop = async (
    e: React.DragEvent,
    targetFolderId: string | null
  ) => {
    if (!isInternalItemDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderKey(null);

    const targetName =
      targetFolderId === null
        ? 'Workspace Root'
        : folders.find((f) => f.id === targetFolderId)?.name || 'Folder';

    // 1. Check if a Note was dropped
    let noteData = draggedNote;
    const rawNote = e.dataTransfer.getData('application/x-kitplan-note');
    if (rawNote) {
      try {
        noteData = JSON.parse(rawNote);
      } catch {
        // use state fallback
      }
    }
    if (noteData) {
      setDraggedNote(null);
      const currentFolder = noteData.folderId || null;
      if (currentFolder === targetFolderId) return;
      if (onMoveNote) {
        await onMoveNote(noteData, targetFolderId);
        const msg = `Moved note "${noteData.title}" to ${targetName}`;
        setMoveFeedback(msg);
        setTimeout(() => {
          setMoveFeedback((prev) => (prev === msg ? null : prev));
        }, 3000);
      }
      return;
    }

    // 2. Otherwise check if a File was dropped
    let fileData = draggedFile;
    const raw = e.dataTransfer.getData('application/x-kitplan-file');
    if (raw) {
      try {
        fileData = JSON.parse(raw);
      } catch {
        // use state fallback
      }
    }
    setDraggedFile(null);

    if (!fileData) return;
    const currentFolder = fileData.folderId || null;
    if (currentFolder === targetFolderId) {
      return;
    }

    await onRenameOrMoveFile(fileData.id, fileData.name, targetFolderId);
    const msg = `Moved "${fileData.name}" to ${targetName}`;
    setMoveFeedback(msg);
    setTimeout(() => {
      setMoveFeedback((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    if (isInternalItemDrag(e)) {
      await handleFolderDrop(e, selectedFolderId);
      setIsDraggingOverUpload(false);
      return;
    }
    e.preventDefault();
    setIsDraggingOverUpload(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onUploadFiles(
        e.dataTransfer.files,
        selectedFolderId,
        uploadStorageMode
      );
    }
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemberError('');
    if (!newMemberName.trim()) {
      setMemberError('Enter a member name or email.');
      return;
    }
    try {
      await onAddMember(
        newMemberName.trim(),
        newMemberRole.trim() || 'Contributor',
        newMemberColor
      );
      setNewMemberName('');
      const nextIdx = (members.length + 1) % WORKSPACE_COLOR_KEYS.length;
      setNewMemberColor(WORKSPACE_COLOR_KEYS[nextIdx]);
    } catch (err) {
      setMemberError(
        err instanceof Error ? err.message : 'Failed to add member.'
      );
    }
  };

  const renderFolderNode = (
    folder: WorkspaceFolder,
    depth: number
  ): React.ReactNode => {
    const children = childrenByParent.get(folder.id) || [];
    const isExpanded = expandedFolders[folder.id] ?? true;
    const isSelected = selectedFolderId === folder.id;
    const isDropTarget = dragOverFolderKey === folder.id;
    const folderFileCount = files.filter(
      (f) => f.folderId === folder.id
    ).length;
    const folderNoteCount = notes.filter(
      (n) => n.folderId === folder.id
    ).length;

    return (
      <div key={folder.id} className="select-none">
        <div
          onClick={() => onSelectFolder(folder.id)}
          onDragOver={(e) => handleFolderDragOver(e, folder.id)}
          onDragLeave={(e) => handleFolderDragLeave(e, folder.id)}
          onDrop={(e) => handleFolderDrop(e, folder.id)}
          className={`group flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg cursor-pointer text-xs transition-all ${
            isDropTarget
              ? 'ring-2 ring-indigo-500 bg-indigo-500/20 text-indigo-800 dark:text-indigo-200 font-semibold scale-[1.01]'
              : isSelected
                ? `${wsPalette.softBgClass} ${wsPalette.textClass} font-semibold border`
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
          style={{ paddingLeft: `${depth * 14 + 10}px` }}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={(e) => toggleExpand(folder.id, e)}
              className="w-4 h-4 flex items-center justify-center rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 text-slate-400"
              title={isExpanded ? 'Collapse folder' : 'Expand folder'}
            >
              {children.length > 0 ? (
                <svg
                  className={`w-3 h-3 transition-transform ${
                    isExpanded ? 'rotate-90' : ''
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
              )}
            </button>
            <svg
              className={`w-4 h-4 shrink-0 ${
                isDropTarget || isSelected
                  ? wsPalette.textClass
                  : 'text-amber-500/90 dark:text-amber-400/90'
              }`}
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path d="M2 6a2 2 0 012-2h4l2 2h6a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
            </svg>
            <span className="truncate" title={folder.name}>
              {folder.name}
            </span>
            {isDropTarget ? (
              <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-indigo-600 text-white font-semibold shrink-0">
                Drop to move here
              </span>
            ) : (
              (folderFileCount > 0 || folderNoteCount > 0) && (
                <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                  {folderFileCount + folderNoteCount}
                </span>
              )
            )}
          </div>

          <div
            className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => handleStartCreateFolder(folder.id)}
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
              title="New Subfolder"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => onDownloadFolderZip(folder.id, folder.name)}
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
              title="Download Folder as ZIP"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={(e) => handleStartEditFolder(folder, e)}
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
              title="Rename or Move Folder"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                />
              </svg>
            </button>
            {confirmDeleteFolderId === folder.id ? (
              <div className="flex items-center gap-1 bg-rose-500/15 px-1.5 py-0.5 rounded">
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteFolder(folder.id);
                    setConfirmDeleteFolderId(null);
                  }}
                  className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteFolderId(null)}
                  className="text-[10px] text-slate-500 hover:underline"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteFolderId(folder.id)}
                className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-500"
                title="Delete Folder"
              >
                <svg
                  className="w-3.5 h-3.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Inline edit form for folder */}
        {editingFolderId === folder.id && (
          <form
            onSubmit={handleSaveEditFolder}
            className="my-1.5 mx-2 p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700 space-y-2 text-xs"
          >
            <div className="font-semibold text-slate-700 dark:text-slate-200">
              Rename / Move Folder
            </div>
            <input
              type="text"
              value={editFolderName}
              onChange={(e) => setEditFolderName(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              placeholder="Folder name"
              autoFocus
            />
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Parent Folder
              </label>
              <select
                value={editFolderParentId || ''}
                onChange={(e) =>
                  setEditFolderParentId(e.target.value ? e.target.value : null)
                }
                className="w-full px-2 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100"
              >
                <option value="">(Root Workspace)</option>
                {folders
                  .filter((f) => f.id !== folder.id)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditingFolderId(null)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-2.5 py-1 rounded font-medium ${wsPalette.primaryBtnClass}`}
              >
                Save
              </button>
            </div>
          </form>
        )}

        {/* Render child folders recursively */}
        {isExpanded && children.length > 0 && (
          <div className="space-y-0.5 mt-0.5">
            {children.map((child) => renderFolderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const rootFolders = childrenByParent.get(null) || [];
  const isRootDropTarget = dragOverFolderKey === '__ROOT__';

  return (
    <aside className="w-full lg:w-80 xl:w-88 shrink-0 bg-white/95 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm flex flex-col overflow-hidden">
      {/* Workspace Sidebar Header */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
        <div className="min-w-0 flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${wsPalette.dotClass}`}
            title={`Workspace theme: ${wsPalette.label}`}
          />
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              KitPlan Workspace Hub
            </div>
            <h2
              className="text-sm font-bold text-slate-900 dark:text-white truncate"
              title={workspaceName}
            >
              {workspaceName}
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenWorkspaceSettings && (
            <button
              type="button"
              onClick={onOpenWorkspaceSettings}
              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 transition-colors"
              title="Customize Workspace & Settings"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </button>
          )}
          <button
            type="button"
            onClick={onDownloadWorkspaceZip}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1 shrink-0 ${wsPalette.badgeClass}`}
            title="Download Entire Workspace as ZIP"
          >
            <svg
              className="w-3.5 h-3.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"
              />
            </svg>
            <span>ZIP All</span>
          </button>
        </div>
      </div>

      {/* Sidebar Switcher Tabs: Explorer vs Members */}
      <div className="grid grid-cols-2 p-1.5 bg-slate-100/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setActiveTab('explorer')}
          className={`py-1.5 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
            activeTab === 'explorer'
              ? `bg-white dark:bg-slate-800 ${wsPalette.textClass} shadow-xs`
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <span>Files & Notes</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
            {files.length + notes.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('members')}
          className={`py-1.5 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
            activeTab === 'members'
              ? `bg-white dark:bg-slate-800 ${wsPalette.textClass} shadow-xs`
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <span>Members</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
            {members.length}
          </span>
        </button>
      </div>

      {activeTab === 'explorer' ? (
        <div className="flex-1 flex flex-col divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {/* Search Bar */}
          <div className="p-2.5">
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search folders, files, notes..."
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
              <svg
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
                />
              </svg>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Folder Tree Section */}
          <div className="p-2.5 space-y-1.5 max-h-64 overflow-y-auto">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Folder Tree
              </span>
              <button
                type="button"
                onClick={() => handleStartCreateFolder(selectedFolderId)}
                className={`text-xs font-semibold hover:underline flex items-center gap-1 ${wsPalette.textClass}`}
              >
                <span>+ New Folder</span>
              </button>
            </div>

            {(draggedFile || draggedNote) && (
              <div className="px-2.5 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-700 dark:text-indigo-300 font-medium flex items-center gap-1.5">
                <svg
                  className="w-3.5 h-3.5 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
                  />
                </svg>
                <span className="truncate">
                  Drop{' '}
                  <strong>
                    {draggedFile ? draggedFile.name : draggedNote?.title}
                  </strong>{' '}
                  onto any folder below
                </span>
              </div>
            )}

            {moveFeedback && (
              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                ✓ {moveFeedback}
              </div>
            )}

            {/* Create Folder Form */}
            {creatingFolderParentId !== undefined && (
              <form
                onSubmit={handleConfirmCreateFolder}
                className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    New Folder
                  </span>
                  <span className="text-[10px] text-slate-500">
                    in{' '}
                    {creatingFolderParentId
                      ? folders.find((f) => f.id === creatingFolderParentId)
                          ?.name || 'Folder'
                      : 'Root'}
                  </span>
                </div>
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="e.g., 04 - Testing & QA"
                  className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  autoFocus
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCreatingFolderParentId(undefined)}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={`px-2.5 py-1 rounded font-semibold ${wsPalette.primaryBtnClass}`}
                  >
                    Create
                  </button>
                </div>
              </form>
            )}

            {/* Root item (also a drop target for moving files to Workspace Root) */}
            <div
              onClick={() => onSelectFolder(null)}
              onDragOver={(e) => handleFolderDragOver(e, null)}
              onDragLeave={(e) => handleFolderDragLeave(e, null)}
              onDrop={(e) => handleFolderDrop(e, null)}
              className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer text-xs transition-all ${
                isRootDropTarget
                  ? 'ring-2 ring-indigo-500 bg-indigo-500/20 text-indigo-800 dark:text-indigo-200 font-semibold scale-[1.01]'
                  : selectedFolderId === null
                    ? `${wsPalette.softBgClass} ${wsPalette.textClass} font-semibold border`
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <div className="flex items-center gap-2">
                <svg
                  className="w-4 h-4 text-indigo-500"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"
                  />
                </svg>
                <span>Workspace Root</span>
              </div>
              {isRootDropTarget ? (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-600 text-white font-semibold">
                  Drop to move to Root
                </span>
              ) : (
                <span className="text-[10px] text-slate-400">ROOT</span>
              )}
            </div>

            {/* Recursive folder tree */}
            <div className="space-y-0.5">
              {rootFolders.map((folder) => renderFolderNode(folder, 0))}
            </div>
          </div>

          {/* Active Folder Contents: Notes & Files + Upload Dropzone */}
          <div className="p-3 flex-1 flex flex-col gap-3 overflow-y-auto">
            {/* Folder Header & Quick Actions */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider font-bold text-slate-400 dark:text-slate-500">
                  {q ? 'Search Results' : 'Current Location'}
                </div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                  {q
                    ? `Matching "${searchQuery}"`
                    : selectedFolder
                      ? selectedFolder.name
                      : 'Workspace Root'}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onCreateNote(selectedFolderId)}
                  className="px-2 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                  title="Create Markdown Note"
                >
                  + Note
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0 ${wsPalette.primaryBtnClass}`}
                  title={
                    uploadStorageMode === 'cloud'
                      ? 'Upload files to Cloud Storage (up to 10 MB)'
                      : uploadStorageMode === 'drive'
                        ? `Upload files to Google Drive (KitPlan - ${workspaceName})`
                        : 'Upload files to Local Server Disk (up to 50 MB)'
                  }
                >
                  {uploading
                    ? 'Uploading...'
                    : uploadStorageMode === 'cloud'
                      ? '+ Upload (Cloud)'
                      : uploadStorageMode === 'drive'
                        ? '+ Upload (Drive)'
                        : '+ Upload (Local)'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      await onUploadFiles(
                        e.target.files,
                        selectedFolderId,
                        uploadStorageMode
                      );
                      e.target.value = '';
                    }
                  }}
                />
              </div>
            </div>

            {/* 3-Way Upload Destination Selector + Drive Auth + Dropzone */}
            <div className="space-y-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Upload Destination
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {uploadStorageMode === 'cloud'
                      ? 'Max 10 MB'
                      : uploadStorageMode === 'drive'
                        ? 'Any size'
                        : 'Max 50 MB'}
                  </span>
                </div>
                <div className="grid grid-cols-3 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-semibold gap-0.5">
                  <button
                    type="button"
                    onClick={() => setUploadStorageMode('cloud')}
                    className={`py-1 px-1.5 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 text-center ${
                      uploadStorageMode === 'cloud'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title="Sync to Firebase Cloud Storage (up to 10 MB per file)"
                  >
                    Cloud
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadStorageMode('drive')}
                    className={`py-1 px-1.5 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 text-center ${
                      uploadStorageMode === 'drive'
                        ? 'bg-sky-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title={`Upload to Google Drive folder "KitPlan - ${workspaceName}" with teammate share links`}
                  >
                    Google Drive
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadStorageMode('local')}
                    className={`py-1 px-1.5 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 text-center ${
                      uploadStorageMode === 'local'
                        ? 'bg-slate-700 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title="Store on Local Server Disk & Browser Vault (up to 50 MB)"
                  >
                    Local
                  </button>
                </div>
              </div>

              {uploadStorageMode === 'drive' && (
                <div className="p-2.5 rounded-xl bg-sky-500/5 border border-sky-500/20 space-y-2">
                  {isDriveConnected ? (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 truncate">
                          {driveUserEmail || 'Google Drive connected'}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          Folder: KitPlan - {workspaceName}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onGoogleDriveSignOut}
                        className="px-2 py-1 rounded-md text-[10px] font-semibold border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Disconnect
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="text-[10px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        Files upload to <strong>KitPlan - {workspaceName}</strong> in your Google Drive with teammate share links.
                      </div>
                      <button
                        type="button"
                        disabled={isDriveSigningIn}
                        onClick={onGoogleDriveSignIn}
                        className="w-full flex items-center justify-center gap-2.5 h-9 px-3 rounded-lg bg-white dark:bg-slate-950 border border-[#747775]/40 dark:border-slate-700 text-[#1F1F1F] dark:text-slate-100 text-xs font-medium shadow-xs hover:bg-slate-50 dark:hover:bg-slate-900 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        aria-label="Sign in with Google"
                      >
                        <svg
                          className="w-4 h-4 shrink-0"
                          viewBox="0 0 48 48"
                          aria-hidden="true"
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                        </svg>
                        <span>
                          {isDriveSigningIn
                            ? 'Connecting Google Drive...'
                            : 'Sign in with Google'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div
                onDragOver={(e) => {
                  if (isInternalItemDrag(e)) {
                    handleFolderDragOver(e, selectedFolderId);
                    return;
                  }
                  e.preventDefault();
                  setIsDraggingOverUpload(true);
                }}
                onDragLeave={() => setIsDraggingOverUpload(false)}
                onDrop={handleDropFiles}
                onClick={() => fileInputRef.current?.click()}
                className={`p-3 rounded-xl border-2 border-dashed text-center cursor-pointer transition-all ${
                  isDraggingOverUpload
                    ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                    : uploadStorageMode === 'cloud'
                      ? 'border-emerald-500/30 dark:border-emerald-500/25 hover:border-emerald-500/60 bg-emerald-500/5 text-slate-600 dark:text-slate-300'
                      : uploadStorageMode === 'drive'
                        ? 'border-sky-500/35 dark:border-sky-500/25 hover:border-sky-500/60 bg-sky-500/5 text-slate-600 dark:text-slate-300'
                        : 'border-slate-200 dark:border-slate-800 hover:border-indigo-400/60 dark:hover:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30 text-slate-500 dark:text-slate-400'
                }`}
              >
                <div className="text-xs font-medium">
                  Drop files to upload to{' '}
                  <strong
                    className={
                      uploadStorageMode === 'cloud'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : uploadStorageMode === 'drive'
                          ? 'text-sky-600 dark:text-sky-400'
                          : 'text-slate-700 dark:text-slate-200'
                    }
                  >
                    {uploadStorageMode === 'cloud'
                      ? 'Cloud'
                      : uploadStorageMode === 'drive'
                        ? 'Google Drive'
                        : 'Local'}
                  </strong>{' '}
                  or{' '}
                  <span className={`${wsPalette.textClass} underline`}>
                    browse
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  {uploadStorageMode === 'cloud'
                    ? 'Synced across teammates & restarts (up to 10 MB per file)'
                    : uploadStorageMode === 'drive'
                      ? 'Stored in Google Drive with shared teammate links (no 10 MB cap)'
                      : 'Local device & server disk only (not shared across devices)'}
                </div>
              </div>

              {uploading && uploadProgressLabel && (
                <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                    <span className="truncate">{uploadProgressLabel}</span>
                    {uploadProgressPercent !== null && (
                      <span className="font-mono tabular-nums shrink-0">
                        {uploadProgressPercent}%
                      </span>
                    )}
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-150 ${
                        uploadStorageMode === 'drive'
                          ? 'bg-sky-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{
                        width: `${Math.max(8, uploadProgressPercent ?? 35)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {uploadErrorBanner && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-[11px]">
                  <div className="flex items-start justify-between gap-2 text-rose-700 dark:text-rose-300 font-medium">
                    <span>{uploadErrorBanner.message}</span>
                    <button
                      type="button"
                      onClick={onDismissUploadError}
                      className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-200 shrink-0 cursor-pointer"
                      aria-label="Dismiss upload message"
                    >
                      ✕
                    </button>
                  </div>
                  {uploadErrorBanner.oversizedFiles &&
                    uploadErrorBanner.oversizedFiles.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onRetryUploadWithMode(
                              uploadErrorBanner.oversizedFiles!,
                              uploadErrorBanner.targetFolderId,
                              'drive'
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                        >
                          Upload to Google Drive
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onRetryUploadWithMode(
                              uploadErrorBanner.oversizedFiles!,
                              uploadErrorBanner.targetFolderId,
                              'local'
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                        >
                          Save as Local
                        </button>
                      </div>
                    )}
                </div>
              )}
            </div>

            {/* Notes List (Draggable to any folder) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Notes ({notesInSelectedFolder.length})
                </span>
                {notesInSelectedFolder.length > 0 && (
                  <span className="text-[10px] text-slate-400 dark:text-slate-500">
                    Drag note onto a folder to move
                  </span>
                )}
              </div>

              {notesInSelectedFolder.length === 0 ? (
                <div className="text-xs text-slate-400 dark:text-slate-500 italic py-1">
                  No notes in this folder.
                </div>
              ) : (
                <div className="space-y-1">
                  {notesInSelectedFolder.map((note) => {
                    const isNoteBeingDragged = draggedNote?.id === note.id;
                    return (
                      <div
                        key={note.id}
                        draggable
                        onDragStart={(e) => handleNoteDragStart(e, note)}
                        onDragEnd={handleNoteDragEnd}
                        onClick={() => onOpenNote(note)}
                        title="Drag onto any folder in the Folder Tree above to move this note"
                        className={`group flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 hover:bg-emerald-500/10 dark:bg-slate-800/50 dark:hover:bg-emerald-500/10 border border-slate-200/70 dark:border-slate-800 cursor-grab active:cursor-grabbing transition-all ${
                          isNoteBeingDragged
                            ? 'opacity-50 ring-2 ring-indigo-500'
                            : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="text-slate-400 dark:text-slate-500 shrink-0 cursor-grab"
                            title="Drag to move note to another folder"
                          >
                            <svg
                              className="w-3.5 h-3.5"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M4 8h16M4 16h16"
                              />
                            </svg>
                          </span>
                          <span className="w-6 h-6 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center text-xs font-bold shrink-0">
                            📝
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                {note.title}
                              </div>
                              <span
                                className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 shrink-0"
                                title="Synced to Firebase Cloud"
                              >
                                Cloud
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              Updated{' '}
                              {new Date(note.updatedAt).toLocaleDateString()}
                            </div>
                          </div>
                        </div>
                        <div
                          className="shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {confirmDeleteNoteId === note.id ? (
                            <div className="flex items-center gap-1 bg-rose-500/15 px-1.5 py-0.5 rounded">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteNote(note.id);
                                  setConfirmDeleteNoteId(null);
                                }}
                                className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteNoteId(null)}
                                className="text-[10px] text-slate-500 hover:underline"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteNoteId(note.id)}
                              className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 transition-opacity"
                              title="Delete Note"
                            >
                              <svg
                                className="w-3.5 h-3.5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                />
                              </svg>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Files List (Draggable to any folder) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Files ({filesInSelectedFolder.length})
                </span>
                {filesInSelectedFolder.length > 0 && (
                  <span className="text-[10px] text-slate-400 dark:text-slate-500">
                    Drag file onto a folder to move
                  </span>
                )}
              </div>

              {filesInSelectedFolder.length === 0 ? (
                <div className="text-xs text-slate-400 dark:text-slate-500 italic py-1">
                  No files uploaded in this folder yet.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filesInSelectedFolder.map((file) => {
                    const isBeingDragged = draggedFile?.id === file.id;
                    return (
                      <div
                        key={file.id}
                        draggable={editingFileId !== file.id}
                        onDragStart={(e) => handleFileDragStart(e, file)}
                        onDragEnd={handleFileDragEnd}
                        title="Drag onto any folder in the Folder Tree above to move this file"
                        className={`p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 transition-all ${
                          editingFileId !== file.id
                            ? 'cursor-grab active:cursor-grabbing hover:border-indigo-400/60 dark:hover:border-indigo-500/50'
                            : ''
                        } ${isBeingDragged ? 'opacity-50 ring-2 ring-indigo-500' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div
                            onClick={() => onPreviewFile(file)}
                            className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer"
                          >
                            <span
                              className="text-slate-400 dark:text-slate-500 shrink-0 cursor-grab"
                              title="Drag to move to another folder"
                            >
                              <svg
                                className="w-3.5 h-3.5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M4 8h16M4 16h16"
                                />
                              </svg>
                            </span>
                            <span
                              className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0 ${wsPalette.badgeClass}`}
                            >
                              📄
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                {file.name}
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono tabular-nums">
                                  {formatBytes(file.size)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleStartEditFile(file);
                                  }}
                                  className={`font-semibold hover:underline cursor-pointer ${
                                    file.storageMode === 'drive'
                                      ? 'text-sky-600 dark:text-sky-400'
                                      : file.isCloudBacked
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                  title="Click to change storage destination (Cloud, Google Drive, or Local)"
                                >
                                  {file.storageMode === 'drive'
                                    ? 'Google Drive'
                                    : file.isCloudBacked
                                      ? file.isChunked && file.chunkCount
                                        ? `Cloud (${file.chunkCount} chunks)`
                                        : 'Cloud'
                                      : 'Local'}
                                </button>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {new Date(file.createdAt).toLocaleDateString()}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {file.storageMode === 'drive' &&
                              file.driveWebViewLink && (
                                <a
                                  href={file.driveWebViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1 rounded hover:bg-sky-500/15 text-sky-600 dark:text-sky-400"
                                  title="Open in Google Drive"
                                >
                                  <svg
                                    className="w-3.5 h-3.5"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={2}
                                      d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                                    />
                                  </svg>
                                </a>
                              )}
                            <button
                              type="button"
                              onClick={() => onDownloadFile(file)}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 cursor-pointer"
                              title="Download File"
                            >
                              <svg
                                className="w-3.5 h-3.5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"
                                />
                              </svg>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEditFile(file)}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 cursor-pointer"
                              title="Rename, Move, or Change Storage Destination"
                            >
                              <svg
                                className="w-3.5 h-3.5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                />
                              </svg>
                            </button>
                            {file.storageMode === 'drive' ? (
                              <button
                                type="button"
                                onClick={() => onDeleteFile(file)}
                                className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 cursor-pointer"
                                title="Delete Google Drive File"
                              >
                                <svg
                                  className="w-3.5 h-3.5"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                  />
                                </svg>
                              </button>
                            ) : confirmDeleteFileId === file.id ? (
                              <div className="flex items-center gap-1 bg-rose-500/15 px-1.5 py-0.5 rounded">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeleteFile(file);
                                    setConfirmDeleteFileId(null);
                                  }}
                                  className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteFileId(null)}
                                  className="text-[10px] text-slate-500 hover:underline cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteFileId(file.id)}
                                className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 cursor-pointer"
                                title="Delete File"
                              >
                                <svg
                                  className="w-3.5 h-3.5"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                  />
                                </svg>
                              </button>
                            )}
                          </div>
                        </div>

                        {editingFileId === file.id && (
                          <form
                            onSubmit={handleSaveEditFile}
                            className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2 text-xs"
                          >
                            <input
                              type="text"
                              value={editFileName}
                              onChange={(e) => setEditFileName(e.target.value)}
                              className="w-full px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                              autoFocus
                            />
                            <div>
                              <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-0.5">
                                Folder Location
                              </label>
                              <select
                                value={editFileFolderId || ''}
                                onChange={(e) =>
                                  setEditFileFolderId(
                                    e.target.value ? e.target.value : null
                                  )
                                }
                                className="w-full px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                              >
                                <option value="">(Workspace Root)</option>
                                {folders.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-0.5">
                                Storage Destination
                              </label>
                              <div className="grid grid-cols-3 gap-1">
                                <button
                                  type="button"
                                  onClick={() => setEditFileStorageMode('cloud')}
                                  className={`py-1 px-1.5 rounded border text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                                    editFileStorageMode === 'cloud'
                                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  Cloud
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditFileStorageMode('drive')}
                                  className={`py-1 px-1.5 rounded border text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                                    editFileStorageMode === 'drive'
                                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300'
                                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  Google Drive
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditFileStorageMode('local')}
                                  className={`py-1 px-1.5 rounded border text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                                    editFileStorageMode === 'local'
                                      ? 'bg-slate-200 dark:bg-slate-800 border-slate-400 dark:border-slate-600 text-slate-800 dark:text-slate-100'
                                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  Local
                                </button>
                              </div>
                            </div>
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingFileId(null)}
                                className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${wsPalette.primaryBtnClass}`}
                              >
                                Save
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Members Management Tab */
        <div className="p-3.5 flex-1 flex flex-col gap-4 overflow-y-auto">
          <form
            onSubmit={handleAddMemberSubmit}
            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2.5"
          >
            <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Add Workspace Member
            </div>
            {memberError && (
              <div className="text-[11px] text-rose-600 dark:text-rose-400">
                {memberError}
              </div>
            )}
            <input
              type="text"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              placeholder="Name (e.g., Sophea, Alex)"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={newMemberRole}
              onChange={(e) => setNewMemberRole(e.target.value)}
              placeholder="Role (e.g., SQL Architect, QA)"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5">
                Member Badge Color
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {WORKSPACE_COLOR_KEYS.map((cKey) => {
                  const pal = COLOR_PALETTES[cKey];
                  const isSelected = newMemberColor === cKey;
                  return (
                    <button
                      key={cKey}
                      type="button"
                      onClick={() => setNewMemberColor(cKey)}
                      className={`w-6 h-6 rounded-full ${pal.swatchClass} transition-transform flex items-center justify-center ${
                        isSelected
                          ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900 scale-110'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      title={pal.label}
                    >
                      {isSelected && (
                        <span className="text-[10px] text-white font-bold">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              type="submit"
              className={`w-full py-1.5 rounded-lg text-xs font-semibold transition-colors ${wsPalette.primaryBtnClass}`}
            >
              + Add Member to Workspace
            </button>
          </form>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Workspace Members ({members.length})
              </span>
              <span className="text-[10px] text-slate-400">
                Click color dot to customize
              </span>
            </div>
            <div className="space-y-2">
              {members.map((m) => {
                const mPalette = getColorPalette(m.color);
                return (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-lg ${mPalette.avatarClass} text-xs font-bold flex items-center justify-center shrink-0 shadow-xs`}
                        >
                          {getMemberInitials(m.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                            {m.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {m.role}
                          </div>
                        </div>
                      </div>
                      {members.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemoveMember(m.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 transition-colors"
                          title="Remove Member from Workspace"
                        >
                          <svg
                            className="w-3.5 h-3.5"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M6 18L18 6M6 6l12 12"
                            />
                          </svg>
                        </button>
                      )}
                    </div>

                    {/* Member Color Customization Swatches */}
                    {onUpdateMember && (
                      <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-700/50">
                        <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                          Color:
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {WORKSPACE_COLOR_KEYS.map((cKey) => {
                            const pal = COLOR_PALETTES[cKey];
                            const active = (m.color || 'indigo') === cKey;
                            return (
                              <button
                                key={cKey}
                                type="button"
                                onClick={() =>
                                  onUpdateMember(m.id || m.name, {
                                    color: cKey,
                                  })
                                }
                                className={`w-5 h-5 rounded-full ${pal.swatchClass} cursor-pointer transition-transform flex items-center justify-center ${
                                  active
                                    ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white dark:ring-offset-slate-900 scale-110'
                                    : 'opacity-70 hover:opacity-100 hover:scale-105'
                                }`}
                                title={`Set ${m.name}'s color to ${pal.label}`}
                                aria-label={`Set ${m.name}'s color to ${pal.label}`}
                              >
                                {active && (
                                  <span className="text-[9px] text-white font-bold leading-none">
                                    ✓
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
