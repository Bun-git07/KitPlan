import { ProjectTask } from '../data/plannerData';

export interface WorkspaceMember {
  id: string;
  name: string;
  role: string;
  color?: string;
  createdAt?: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  description: string;
  color: string;
  isDefault: boolean;
  requiresPasswordSetup: boolean;
  memberCount: number;
  fileCount: number;
  noteCount: number;
  members: Array<{
    id: string;
    member_name: string;
    role: string;
    color?: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceFolder {
  id: string;
  parentId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export type FileStorageMode = 'cloud' | 'drive' | 'local';

export interface WorkspaceFileItem {
  id: string;
  folderId: string | null;
  name: string;
  mimeType: string;
  size: number;
  storageMode?: FileStorageMode;
  isCloudBacked?: boolean;
  isChunked?: boolean;
  chunkCount?: number;
  hasLocalBinary?: boolean;
  driveFileId?: string | null;
  driveFolderId?: string | null;
  driveWebViewLink?: string | null;
  driveDownloadLink?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceNoteItem {
  id: string;
  folderId: string | null;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceFullPayload {
  workspace: {
    id: string;
    name: string;
    description: string;
    color: string;
    isDefault: boolean;
    createdAt: string;
    updatedAt: string;
  };
  members: WorkspaceMember[];
  tasks: ProjectTask[];
  folders: WorkspaceFolder[];
  files: WorkspaceFileItem[];
  notes: WorkspaceNoteItem[];
}
