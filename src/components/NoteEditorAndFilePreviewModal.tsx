import React, { useEffect, useState } from 'react';
import {
  WorkspaceFileItem,
  WorkspaceFolder,
  WorkspaceNoteItem,
} from '../types/kitplan';
import { downloadFileChunksFromFirestore } from '../lib/firebase';
import { triggerBlobDownload } from '../utils/download';
import { downloadGoogleDriveFileBlob } from '../utils/googleDrive';
import { getFileBlobFromBrowserVault } from '../utils/localFileVault';
import { formatBytes, getFileKindLabel } from './WorkspaceSidebarExplorer';

interface NoteEditorModalProps {
  note: WorkspaceNoteItem;
  folders: WorkspaceFolder[];
  onClose: () => void;
  onSaveNote: (
    noteId: string,
    title: string,
    content: string,
    folderId: string | null
  ) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
}

// Safe lightweight Markdown-to-React renderer (no raw innerHTML injection)
function renderSafeMarkdownPreview(markdown: string) {
  const lines = markdown.split('\n');
  const elements: React.ReactNode[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];

  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      if (inCodeBlock) {
        elements.push(
          <pre
            key={`code-${idx}`}
            className="p-3.5 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto my-3 border border-slate-800"
          >
            <code>{codeLines.join('\n')}</code>
          </pre>
        );
        codeLines = [];
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      return;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      return;
    }

    if (line.startsWith('# ')) {
      elements.push(
        <h1
          key={idx}
          className="text-xl font-bold text-slate-900 dark:text-white mt-4 mb-2"
        >
          {line.slice(2)}
        </h1>
      );
    } else if (line.startsWith('## ')) {
      elements.push(
        <h2
          key={idx}
          className="text-base font-bold text-slate-800 dark:text-slate-100 mt-4 mb-1.5"
        >
          {line.slice(3)}
        </h2>
      );
    } else if (line.startsWith('### ')) {
      elements.push(
        <h3
          key={idx}
          className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-3 mb-1"
        >
          {line.slice(4)}
        </h3>
      );
    } else if (line.trim().startsWith('- ')) {
      elements.push(
        <li
          key={idx}
          className="ml-5 list-disc text-sm text-slate-700 dark:text-slate-300 my-0.5"
        >
          {line.trim().slice(2)}
        </li>
      );
    } else if (line.trim() === '') {
      elements.push(<div key={idx} className="h-2" />);
    } else {
      elements.push(
        <p
          key={idx}
          className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
        >
          {line}
        </p>
      );
    }
  });

  if (inCodeBlock && codeLines.length > 0) {
    elements.push(
      <pre
        key="code-unclosed"
        className="p-3.5 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto my-3"
      >
        <code>{codeLines.join('\n')}</code>
      </pre>
    );
  }

  return elements;
}

export function BuiltInNoteEditorModal({
  note,
  folders,
  onClose,
  onSaveNote,
  onDeleteNote,
}: NoteEditorModalProps) {
  const [title, setTitle] = useState<string>(note.title);
  const [content, setContent] = useState<string>(note.content);
  const [folderId, setFolderId] = useState<string | null>(note.folderId);
  const [editorMode, setEditorMode] = useState<'split' | 'write' | 'preview'>(
    'split'
  );
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');

  // Auto-save after 600ms of inactivity
  useEffect(() => {
    if (
      title === note.title &&
      content === note.content &&
      folderId === note.folderId
    ) {
      return;
    }
    setSaveStatus('saving');
    const timer = window.setTimeout(async () => {
      await onSaveNote(note.id, title, content, folderId);
      setSaveStatus('saved');
    }, 600);
    return () => window.clearTimeout(timer);
  }, [title, content, folderId, note.id]);

  const insertSnippet = (snippet: string) => {
    setContent((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${snippet}`);
  };

  const handleExportNoteFile = (ext: 'md' | 'txt') => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const safeName =
      title.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase() || 'note';
    triggerBlobDownload(blob, `${safeName}.${ext}`);
  };

  return (
    <div
      className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="kp-animate-modal-card w-full max-w-5xl h-[85vh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Note Bar */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[240px]">
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
              NOTE
            </span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Note title..."
              className="flex-1 text-base font-bold bg-transparent border-b border-transparent focus:border-indigo-500 focus:outline-none px-1 py-0.5"
            />
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <span className="text-xs font-mono text-slate-400 mr-1">
              {saveStatus === 'saving' ? 'Auto-saving...' : 'Saved to DB'}
            </span>

            <select
              value={folderId || ''}
              onChange={(e) => setFolderId(e.target.value || null)}
              aria-label="Assign note to folder"
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              <option value="">Folder: Workspace Root</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  Folder: {f.name}
                </option>
              ))}
            </select>

            <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {(['write', 'split', 'preview'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setEditorMode(mode)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold capitalize transition cursor-pointer ${
                    editorMode === mode
                      ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleExportNoteFile('md')}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold transition cursor-pointer"
              title="Export as Markdown (.md)"
            >
              Export .MD
            </button>

            <button
              type="button"
              onClick={() => handleExportNoteFile('txt')}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold transition cursor-pointer"
              title="Export as Plain Text (.txt)"
            >
              Export .TXT
            </button>

            <button
              type="button"
              onClick={async () => {
                await onDeleteNote(note.id);
                onClose();
              }}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
            >
              Delete
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              aria-label="Close Note Editor"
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
        </div>

        {/* Formatting Toolbar */}
        <div className="px-6 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => insertSnippet('## Section Heading\n')}
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium hover:border-indigo-500 transition cursor-pointer"
          >
            H2 Heading
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('- Bullet item\n')}
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium hover:border-indigo-500 transition cursor-pointer"
          >
            Bullet List
          </button>
          <button
            type="button"
            onClick={() =>
              insertSnippet(
                '```sql\nSELECT * FROM patients WHERE patient_id = 1;\n```\n'
              )
            }
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono font-medium hover:border-indigo-500 transition cursor-pointer"
          >
            + SQL Code Block
          </button>
        </div>

        {/* Editor & Live Preview Content Area */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {(editorMode === 'write' || editorMode === 'split') && (
            <div
              className={`flex flex-col h-full overflow-hidden ${
                editorMode === 'write' ? 'lg:col-span-2' : ''
              }`}
            >
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write Markdown notes, SQL snippets, or project documentation..."
                className="w-full h-full p-6 bg-transparent font-mono text-sm leading-relaxed resize-none focus:outline-none"
              />
            </div>
          )}

          {(editorMode === 'preview' || editorMode === 'split') && (
            <div
              className={`p-6 overflow-y-auto bg-slate-50/40 dark:bg-slate-950/30 ${
                editorMode === 'preview' ? 'lg:col-span-2' : ''
              }`}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-3">
                Live Markdown Preview
              </div>
              <div className="space-y-1">
                {renderSafeMarkdownPreview(content)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface FilePreviewModalProps {
  workspaceId: string;
  token: string;
  file: WorkspaceFileItem;
  folders: WorkspaceFolder[];
  driveToken: string | null;
  onEnsureHydrated?: (file: WorkspaceFileItem) => Promise<void>;
  onClose: () => void;
  onDownload: (file: WorkspaceFileItem) => Promise<void>;
  onDelete: (file: WorkspaceFileItem) => Promise<void>;
}

export function UniversalFilePreviewModal({
  workspaceId,
  token,
  file,
  folders,
  driveToken,
  onEnsureHydrated,
  onClose,
  onDownload,
  onDelete,
}: FilePreviewModalProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const isDriveFile = file.storageMode === 'drive';
  const lowerName = file.name.toLowerCase();
  const isImage =
    file.mimeType.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(lowerName);
  const isPdf =
    file.mimeType === 'application/pdf' || lowerName.endsWith('.pdf');
  const isAudio =
    file.mimeType.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|flac)$/i.test(lowerName);
  const isVideo =
    file.mimeType.startsWith('video/') ||
    /\.(mp4|webm|mov|mkv)$/i.test(lowerName);
  const isTextOrCode =
    file.mimeType.startsWith('text/') ||
    file.mimeType === 'application/json' ||
    /\.(txt|md|sql|json|csv|ts|tsx|js|jsx|py|html|css|xml|yml|yaml|sh|log)$/i.test(
      lowerName
    );

  useEffect(() => {
    let active = true;
    let createdObjectUrl: string | null = null;

    async function fetchPreview() {
      setIsLoading(true);
      setLoadError(null);
      setBlobUrl(null);
      setTextContent(null);

      try {
        let blob: Blob | null = null;

        if (isDriveFile) {
          // If signed in to Google Drive and file is <= 15 MB, fetch preview directly from Drive API
          if (
            driveToken &&
            file.driveFileId &&
            file.size <= 15 * 1024 * 1024 &&
            (isImage || isPdf || isAudio || isVideo || isTextOrCode)
          ) {
            try {
              blob = await downloadGoogleDriveFileBlob(
                driveToken,
                file.driveFileId
              );
            } catch {
              blob = null;
            }
          }
          if (!blob) {
            if (active) setIsLoading(false);
            return;
          }
        } else {
          blob = await getFileBlobFromBrowserVault(file.id);

          if (!blob && file.isChunked && file.chunkCount && file.chunkCount > 0) {
            try {
              blob = await downloadFileChunksFromFirestore(
                workspaceId,
                file.id,
                file.chunkCount,
                file.mimeType
              );
            } catch {
              blob = null;
            }
          }

          if (!blob) {
            if (file.isChunked && onEnsureHydrated) {
              await onEnsureHydrated(file);
            }

            const res = await fetch(
              `/api/workspaces/${workspaceId}/files/${file.id}/content`,
              {
                headers: {
                  Authorization: `Bearer ${token}`,
                },
              }
            );
            if (!res.ok) {
              throw new Error('Could not load file preview');
            }
            blob = await res.blob();
          }
        }

        if (!active || !blob) return;

        if (isTextOrCode) {
          const text = await blob.text();
          if (active) setTextContent(text);
        } else if (isImage || isPdf || isAudio || isVideo) {
          createdObjectUrl = URL.createObjectURL(blob);
          setBlobUrl(createdObjectUrl);
        }
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Preview unavailable'
          );
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    fetchPreview();

    return () => {
      active = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [workspaceId, file.id, file.storageMode, file.driveFileId, driveToken, token]);

  const folderName = file.folderId
    ? folders.find((f) => f.id === file.folderId)?.name || 'Folder'
    : 'Workspace Root';

  const storageLabel =
    file.storageMode === 'drive'
      ? 'Google Drive'
      : file.isCloudBacked
        ? file.isChunked
          ? `Cloud (${file.chunkCount || 1} chunks)`
          : 'Cloud'
        : 'Local';

  const handleCopyDriveLink = async () => {
    if (!file.driveWebViewLink) return;
    try {
      await navigator.clipboard.writeText(file.driveWebViewLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="kp-animate-modal-card w-full max-w-4xl max-h-[88vh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 shrink-0">
              {getFileKindLabel(file.mimeType, file.name)}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold truncate">
                {file.name}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {formatBytes(file.size)} · {storageLabel} · {folderName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDriveFile && file.driveWebViewLink && (
              <a
                href={file.driveWebViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition whitespace-nowrap"
              >
                <span>Open in Drive</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => onDownload(file)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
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
                  d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"
                />
              </svg>
              <span>Download</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                await onDelete(file);
                if (!isDriveFile) {
                  onClose();
                }
              }}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition cursor-pointer whitespace-nowrap"
            >
              Delete
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              aria-label="Close File Preview"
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
        </div>

        {/* Preview Body */}
        <div className="flex-1 overflow-auto p-6 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-center min-h-[360px]">
          {isLoading ? (
            <div className="text-sm text-slate-500 font-mono">
              {file.isChunked
                ? 'Reassembling cloud chunks...'
                : 'Loading file preview...'}
            </div>
          ) : loadError ? (
            <div className="text-sm text-rose-500">{loadError}</div>
          ) : isImage && blobUrl ? (
            <img
              src={blobUrl}
              alt={file.name}
              referrerPolicy="no-referrer"
              className="max-h-[68vh] max-w-full rounded-xl object-contain shadow-md"
            />
          ) : isPdf && blobUrl ? (
            <iframe
              src={blobUrl}
              title={file.name}
              className="w-full h-[68vh] rounded-xl border border-slate-200 dark:border-slate-800 bg-white"
            />
          ) : isAudio && blobUrl ? (
            <div className="w-full max-w-md p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 text-center">
              <div className="text-sm font-bold">{file.name}</div>
              <audio controls src={blobUrl} className="w-full" />
            </div>
          ) : isVideo && blobUrl ? (
            <video
              controls
              src={blobUrl}
              className="max-h-[68vh] max-w-full rounded-xl shadow-lg"
            />
          ) : isTextOrCode && textContent !== null ? (
            <pre className="w-full h-[65vh] p-4 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs overflow-auto border border-slate-800">
              <code>{textContent}</code>
            </pre>
          ) : isDriveFile ? (
            /* Shared Google Drive Link Card */
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center space-y-4 shadow-sm">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-300 font-mono font-bold text-sm flex items-center justify-center">
                Drive
              </div>
              <div>
                <h4 className="text-base font-bold break-all">{file.name}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                  {formatBytes(file.size)} · Shared Google Drive File
                </p>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Stored in the workspace Google Drive folder with shared viewer
                access for your teammates.
              </p>
              <div className="flex flex-col gap-2">
                {file.driveWebViewLink && (
                  <a
                    href={file.driveWebViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition inline-flex items-center justify-center"
                  >
                    Open in Google Drive
                  </a>
                )}
                {file.driveWebViewLink && (
                  <button
                    type="button"
                    onClick={handleCopyDriveLink}
                    className="w-full py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold transition cursor-pointer"
                  >
                    {copiedLink ? 'Copied Share Link' : 'Copy Share Link'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* Clean Download Card for Binary Formats (Word, Excel, PPT, ZIP, etc.) */
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center space-y-4 shadow-sm">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-mono font-bold text-sm flex items-center justify-center">
                {getFileKindLabel(file.mimeType, file.name)}
              </div>
              <div>
                <h4 className="text-base font-bold break-all">{file.name}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                  {formatBytes(file.size)} · {file.mimeType}
                </p>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                This binary format is stored safely in KitPlan storage and can
                be downloaded in its original format.
              </p>
              <button
                type="button"
                onClick={() => onDownload(file)}
                className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer"
              >
                Download Original File ({formatBytes(file.size)})
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
