import * as archiver from 'archiver';
import Database from 'better-sqlite3';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { getApps, initializeApp } from 'firebase/app';
import { doc, getDoc, getFirestore, type Firestore } from 'firebase/firestore';
import fs from 'fs';
import multer from 'multer';
import os from 'os';
import path from 'path';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { getDefaultTasks } from '../data/plannerData';

dotenv.config();

const IS_VERCEL = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.NOW_REGION
);

const DATA_DIR = IS_VERCEL
  ? path.resolve(os.tmpdir(), 'kitplan-data')
  : path.resolve(process.cwd(), 'data');
const STORAGE_ROOT = path.resolve(DATA_DIR, 'storage');
const DB_PATH = path.resolve(DATA_DIR, 'kitplan.db');

fs.mkdirSync(STORAGE_ROOT, { recursive: true });

// Ephemeral or environment-backed token signing key (never stored in .env.example)
const SESSION_SECRET =
  process.env.KITPLAN_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize SQLite Relational Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT 'indigo',
    password_hash TEXT NOT NULL DEFAULT '',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workspace_members (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    member_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Contributor',
    color TEXT NOT NULL DEFAULT 'indigo',
    created_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS workspace_tasks (
    workspace_id TEXT PRIMARY KEY,
    tasks_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    parent_id TEXT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (parent_id) REFERENCES folders(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    folder_id TEXT,
    name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    storage_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    folder_id TEXT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Safe column migrations for existing SQLite databases
try {
  db.exec(`ALTER TABLE workspaces ADD COLUMN color TEXT NOT NULL DEFAULT 'indigo'`);
} catch {
  // Column already exists
}

try {
  db.exec(`ALTER TABLE workspace_members ADD COLUMN color TEXT NOT NULL DEFAULT 'indigo'`);
  db.prepare(`UPDATE workspace_members SET color = 'emerald' WHERE member_name = 'Rith' AND color = 'indigo'`).run();
  db.prepare(`UPDATE workspace_members SET color = 'amber' WHERE member_name = 'Hout' AND color = 'indigo'`).run();
  db.prepare(`UPDATE workspace_members SET color = 'purple' WHERE member_name = 'Kun' AND color = 'indigo'`).run();
} catch {
  // Column already exists
}

try {
  db.exec(`ALTER TABLE files ADD COLUMN storage_mode TEXT NOT NULL DEFAULT 'cloud'`);
} catch {
  // Column already exists
}

try {
  db.exec(`ALTER TABLE files ADD COLUMN is_chunked INTEGER NOT NULL DEFAULT 0`);
} catch {
  // Column already exists
}

try {
  db.exec(`ALTER TABLE files ADD COLUMN chunk_count INTEGER NOT NULL DEFAULT 0`);
} catch {
  // Column already exists
}

try {
  db.exec(`ALTER TABLE files ADD COLUMN drive_file_id TEXT`);
} catch {
  // Column already exists
}

try {
  db.exec(`ALTER TABLE files ADD COLUMN drive_folder_id TEXT`);
} catch {
  // Column already exists
}

try {
  db.exec(`ALTER TABLE files ADD COLUMN drive_web_view_link TEXT`);
} catch {
  // Column already exists
}

try {
  db.exec(`ALTER TABLE files ADD COLUMN drive_download_link TEXT`);
} catch {
  // Column already exists
}

const PALETTE_KEYS = [
  'indigo',
  'emerald',
  'amber',
  'purple',
  'rose',
  'sky',
  'teal',
  'orange',
] as const;

function sanitizeColorKey(raw: unknown, fallback = 'indigo'): string {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (PALETTE_KEYS as readonly string[]).includes(val) ? val : fallback;
}

// Password hashing & verification utilities using scrypt + timingSafeEqual
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derivedKey}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

function verifyInputMatchesSecret(input: string, secret: string): boolean {
  const inputHash = crypto.createHash('sha256').update(input).digest();
  const secretHash = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(inputHash, secretHash);
}

// Signed Bearer Token utilities
function issueWorkspaceToken(workspaceId: string): string {
  const payload = JSON.stringify({
    workspaceId,
    iat: Date.now(),
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
  });
  const payloadB64 = Buffer.from(payload).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyWorkspaceToken(
  token: string,
  expectedWorkspaceId: string
): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const [payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payloadB64)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (
      sigBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
      return false;
    }
    const decoded = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    );
    if (decoded.workspaceId !== expectedWorkspaceId) return false;
    if (typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// Strict file confinement check inside STORAGE_ROOT
function resolveSafeStoragePath(storageKey: string): string {
  const resolved = path.resolve(STORAGE_ROOT, storageKey);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

const CLOUD_INLINE_FILE_MAX_BYTES = 65536; // 64 KB max for inline text/binary inside main workspace doc
const CLOUD_CHUNKED_FILE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB max per file via Firestore subcollection chunks
const CLOUD_CHUNK_RAW_BYTES = 512 * 1024; // 512 KB raw binary per Firestore chunk (~683 KB Base64)
const CLOUD_TOTAL_INLINE_MAX_BYTES = 262144; // 256 KB cumulative inline budget per workspace doc

function isTextFileForCloud(mimeType: string, filename: string): boolean {
  const lowerName = (filename || '').toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  const textExtensions = [
    '.sql',
    '.md',
    '.markdown',
    '.txt',
    '.json',
    '.csv',
    '.tsv',
    '.xml',
    '.yml',
    '.yaml',
    '.html',
    '.css',
    '.js',
    '.jsx',
    '.ts',
    '.tsx',
    '.py',
    '.sh',
    '.env',
    '.ini',
    '.conf',
    '.log',
  ];
  if (textExtensions.some((ext) => lowerName.endsWith(ext))) {
    return true;
  }
  if (
    lowerMime.startsWith('text/') ||
    lowerMime === 'application/json' ||
    lowerMime === 'application/sql' ||
    lowerMime === 'application/xml' ||
    lowerMime === 'application/javascript'
  ) {
    return true;
  }
  return false;
}

function isEligibleForCloudBackup(
  size: number,
  storageMode = 'cloud'
): boolean {
  if (storageMode === 'local') return false;
  if (storageMode === 'drive') return true;
  if (size < 0) return false;
  return size <= CLOUD_CHUNKED_FILE_MAX_BYTES;
}

function computeChunkCount(size: number): number {
  if (size <= 0) return 1;
  return Math.ceil(size / CLOUD_CHUNK_RAW_BYTES);
}

// Lazy Firestore client helper (uses firebase-applet-config.json without Admin SDK IAM)
let serverFirestoreDb: Firestore | null = null;
function getServerFirestore(): Firestore | null {
  if (serverFirestoreDb) return serverFirestoreDb;
  try {
    if (!firebaseConfig?.projectId || !firebaseConfig?.firestoreDatabaseId) {
      return null;
    }
    const existingApp = getApps().find((a) => a.name === 'kitplan-server');
    const app =
      existingApp || initializeApp(firebaseConfig, 'kitplan-server');
    serverFirestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    return serverFirestoreDb;
  } catch {
    return null;
  }
}

async function fetchCloudChunkedFileBuffer(
  workspaceId: string,
  fileId: string,
  chunkCount: number
): Promise<Buffer | null> {
  const fsDb = getServerFirestore();
  if (!fsDb || chunkCount <= 0 || chunkCount > 22) return null;
  const safeWsId = workspaceId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeFileId = fileId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const buffers: Buffer[] = [];
  for (let i = 0; i < chunkCount; i++) {
    try {
      const snap = await getDoc(
        doc(
          fsDb,
          'kitplan_workspaces',
          safeWsId,
          'file_chunks',
          `${safeFileId}_c${i}`
        )
      );
      if (!snap.exists()) return null;
      const b64 = snap.data()?.dataBase64;
      if (typeof b64 !== 'string') return null;
      buffers.push(Buffer.from(b64, 'base64'));
    } catch {
      return null;
    }
  }
  return Buffer.concat(buffers);
}

// Seed the existing Hospital & Pharmacy Management System workspace if not yet created
function seedDefaultWorkspace() {
  const alreadySeeded = db
    .prepare('SELECT value FROM app_meta WHERE key = ?')
    .get('default_workspace_seeded');
  const existing = db
    .prepare('SELECT id FROM workspaces WHERE id = ?')
    .get('ws-hospital-pharmacy');
  if (existing) {
    if (!alreadySeeded) {
      db.prepare(
        'INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)'
      ).run('default_workspace_seeded', '1');
    }
    return;
  }
  if (alreadySeeded) return;

  db.prepare(
    'INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)'
  ).run('default_workspace_seeded', '1');

  const now = '2025-01-01T00:00:00.000Z';
  const wsId = 'ws-hospital-pharmacy';

  const insertWorkspace = db.prepare(`
    INSERT INTO workspaces (id, name, description, color, password_hash, is_default, created_at, updated_at)
    VALUES (?, ?, ?, 'indigo', ?, 1, ?, ?)
  `);

  insertWorkspace.run(
    wsId,
    'Hospital & Pharmacy Management System',
    'MySQL Relational Database Engineering · Team Project Planner (BUN, Rith, Hout & Kun)',
    '',
    now,
    now
  );

  const insertMember = db.prepare(`
    INSERT INTO workspace_members (id, workspace_id, member_name, role, color, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const defaultMembers = [
    { name: 'BUN', role: 'Concept, ER & Slides', color: 'indigo' },
    { name: 'Rith', role: 'Relational, Data & Report', color: 'emerald' },
    { name: 'Hout', role: 'SQL DDL Architecture', color: 'amber' },
    { name: 'Kun', role: 'SQL DML & Report', color: 'purple' },
  ];
  for (const m of defaultMembers) {
    insertMember.run(crypto.randomUUID(), wsId, m.name, m.role, m.color, now);
  }

  db.prepare(`
    INSERT INTO workspace_tasks (workspace_id, tasks_json, updated_at)
    VALUES (?, ?, ?)
  `).run(wsId, JSON.stringify(getDefaultTasks()), now);

  // Seed default folders
  const folder1Id = 'folder-phase1-er';
  const folder2Id = 'folder-phase2-sql';
  const folder3Id = 'folder-phase3-report';
  const folder2SubId = 'folder-phase2-queries';

  const insertFolder = db.prepare(`
    INSERT INTO folders (id, workspace_id, parent_id, name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertFolder.run(
    folder1Id,
    wsId,
    null,
    '01 - ER Diagram & Conceptual Design',
    now,
    now
  );
  insertFolder.run(
    folder2Id,
    wsId,
    null,
    '02 - MySQL Schema (DDL & DML)',
    now,
    now
  );
  insertFolder.run(
    folder2SubId,
    wsId,
    folder2Id,
    'Sample Queries & Views',
    now,
    now
  );
  insertFolder.run(
    folder3Id,
    wsId,
    null,
    '03 - Final Report & Presentation',
    now,
    now
  );

  // Seed starter workspace notes
  const insertNote = db.prepare(`
    INSERT INTO notes (id, workspace_id, folder_id, title, content, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  insertNote.run(
    'note-er-spec',
    wsId,
    folder1Id,
    'ER Diagram & Core Entities Specification',
    `# Hospital & Pharmacy Management System — Core Entities

Owner: **BUN** (Tasks 1–3)

## 1. Primary Entities
- **Patients** (\`patient_id\`, \`full_name\`, \`dob\`, \`gender\`, \`phone\`, \`insurance_no\`)
- **Doctors** (\`doctor_id\`, \`full_name\`, \`specialization\`, \`license_no\`, \`department_id\`)
- **Appointments** (\`appointment_id\`, \`patient_id\`, \`doctor_id\`, \`scheduled_at\`, \`status\`, \`diagnosis_summary\`)
- **Prescriptions** (\`prescription_id\`, \`appointment_id\`, \`issued_at\`, \`notes\`)
- **Medications** (\`medication_id\`, \`generic_name\`, \`brand_name\`, \`unit_price\`, \`stock_qty\`, \`expiry_date\`)
- **Prescription_Items** (\`item_id\`, \`prescription_id\`, \`medication_id\`, \`dosage\`, \`quantity\`, \`dispensed\`)

## 2. Key Relationships
- A **Patient** books one-to-many **Appointments** with **Doctors**.
- Each **Appointment** generates zero-or-one **Prescription**.
- **Prescriptions** and **Medications** form a many-to-many relationship resolved via **Prescription_Items**.`,
    now,
    now
  );

  insertNote.run(
    'note-ddl-draft',
    wsId,
    folder2Id,
    'MySQL DDL Schema Reference',
    `# MySQL 8.0 DDL Reference Script

Owners: **Rith** (Task 4 Relational Model) & **Hout** (Task 5 DDL)

\`\`\`sql
CREATE TABLE patients (
  patient_id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  dob DATE NOT NULL,
  phone VARCHAR(30) NOT NULL,
  insurance_no VARCHAR(64) UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE medications (
  medication_id INT AUTO_INCREMENT PRIMARY KEY,
  brand_name VARCHAR(120) NOT NULL,
  generic_name VARCHAR(120) NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL CHECK (unit_price >= 0),
  stock_qty INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  expiry_date DATE NOT NULL
);
\`\`\`
`,
    now,
    now
  );

  insertNote.run(
    'note-report-checklist',
    wsId,
    folder3Id,
    'Academic Report & Slides Handoff',
    `# Final Report & Slides Outline

Owners: **Rith & Kun** (Task 8 Joint Report) → **BUN** (Task 9 Slides)

## Report Structure (< 5 Pages)
1. **Conceptual Overview & Objectives** (BUN)
2. **Entity-Relationship Diagram** (BUN)
3. **Normalized Relational Schema** (Rith)
4. **MySQL DDL & Sample Data** (Hout & Rith)
5. **Real-World DML Queries & Pharmacy Inventory Operations** (Kun)`,
    now,
    now
  );
}

seedDefaultWorkspace();

function restoreWorkspacesIntoSqlite(cloudWorkspaces: Array<Record<string, any>>) {
  const restoreTx = db.transaction(() => {
    for (const cw of cloudWorkspaces) {
      if (!cw || typeof cw.id !== 'string' || !cw.id.trim()) continue;
      const wsId = String(cw.id).trim();
      const existingWs = db
        .prepare('SELECT id, updated_at, password_hash FROM workspaces WHERE id = ?')
        .get(wsId) as
        | { id: string; updated_at: string; password_hash: string }
        | undefined;

      const existingTasksRow = db
        .prepare('SELECT tasks_json FROM workspace_tasks WHERE workspace_id = ?')
        .get(wsId) as { tasks_json: string } | undefined;

      let localTasksArePristine = false;
      const cloudHasTaskProgress =
        Array.isArray(cw.tasks) &&
        cw.tasks.length > 0 &&
        cw.tasks.some(
          (t: { status?: string; notes?: string; subtasks?: Array<{ done?: boolean }> }) =>
            t.status !== 'To Do' ||
            Boolean(t.notes) ||
            (Array.isArray(t.subtasks) && t.subtasks.some((s) => Boolean(s.done)))
        );

      if (existingTasksRow?.tasks_json && cloudHasTaskProgress) {
        try {
          const parsedLocal = JSON.parse(existingTasksRow.tasks_json);
          if (Array.isArray(parsedLocal) && parsedLocal.length > 0) {
            localTasksArePristine = parsedLocal.every(
              (t: { status?: string; notes?: string; subtasks?: Array<{ done?: boolean }> }) =>
                t.status === 'To Do' &&
                !t.notes &&
                (Array.isArray(t.subtasks) ? t.subtasks.every((s) => !s.done) : true)
            );
          }
        } catch {
          localTasksArePristine = true;
        }
      }

      let hasMissingCloudFolders = false;
      if (Array.isArray(cw.folders) && cw.folders.length > 0) {
        for (const cf of cw.folders) {
          if (!cf || !cf.id) continue;
          const localFolder = db
            .prepare('SELECT id FROM folders WHERE id = ? AND workspace_id = ?')
            .get(String(cf.id), wsId);
          if (!localFolder) {
            hasMissingCloudFolders = true;
            break;
          }
        }
      }

      let hasMissingCloudNotes = false;
      if (Array.isArray(cw.notes) && cw.notes.length > 0) {
        for (const cn of cw.notes) {
          if (!cn || !cn.id) continue;
          const localNote = db
            .prepare('SELECT id FROM notes WHERE id = ? AND workspace_id = ?')
            .get(String(cn.id), wsId);
          if (!localNote) {
            hasMissingCloudNotes = true;
            break;
          }
        }
      }

      let hasMissingCloudFiles = false;
      if (Array.isArray(cw.files) && cw.files.length > 0) {
        for (const cf of cw.files) {
          if (!cf || !cf.id) continue;
          const localFileRow = db
            .prepare('SELECT id, storage_key, storage_mode FROM files WHERE id = ? AND workspace_id = ?')
            .get(String(cf.id), wsId) as { id: string; storage_key: string; storage_mode?: string } | undefined;
          if (!localFileRow) {
            hasMissingCloudFiles = true;
            break;
          }
          if (cf.storageMode === 'drive' || cf.isChunked) {
            continue;
          }
          if (
            typeof cf.textContent !== 'string' &&
            typeof cf.base64Content !== 'string'
          ) {
            continue;
          }
          try {
            const p = resolveSafeStoragePath(localFileRow.storage_key);
            if (!fs.existsSync(p)) {
              hasMissingCloudFiles = true;
              break;
            }
          } catch {
            hasMissingCloudFiles = true;
            break;
          }
        }
      }

      const localIsNewer =
        Boolean(existingWs) &&
        typeof cw.updatedAt === 'string' &&
        Boolean(existingWs?.updated_at) &&
        existingWs!.updated_at > cw.updatedAt;

      const shouldRestore =
        !existingWs ||
        (!localIsNewer &&
          (localTasksArePristine ||
            hasMissingCloudFolders ||
            hasMissingCloudNotes ||
            hasMissingCloudFiles ||
            (!existingWs.password_hash && Boolean(cw.passwordHash)) ||
            (typeof cw.updatedAt === 'string' && cw.updatedAt > existingWs.updated_at)));

      if (!shouldRestore) continue;

      const now = new Date().toISOString();
      const createdAt = typeof cw.createdAt === 'string' && cw.createdAt ? cw.createdAt : now;
      const updatedAt = typeof cw.updatedAt === 'string' && cw.updatedAt ? cw.updatedAt : now;
      const passwordHash =
        typeof cw.passwordHash === 'string' && cw.passwordHash
          ? cw.passwordHash
          : existingWs?.password_hash || '';
      const wsColor = sanitizeColorKey(cw.color, 'indigo');

      db.prepare(
        `
        INSERT INTO workspaces (id, name, description, color, password_hash, is_default, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          color = excluded.color,
          password_hash = CASE WHEN excluded.password_hash != '' THEN excluded.password_hash ELSE workspaces.password_hash END,
          updated_at = excluded.updated_at
      `
      ).run(
        wsId,
        String(cw.name || 'Workspace'),
        String(cw.description || ''),
        wsColor,
        passwordHash,
        cw.isDefault ? 1 : 0,
        createdAt,
        updatedAt
      );

      if (Array.isArray(cw.tasks)) {
        db.prepare(
          `
          INSERT INTO workspace_tasks (workspace_id, tasks_json, updated_at)
          VALUES (?, ?, ?)
          ON CONFLICT(workspace_id) DO UPDATE SET
            tasks_json = excluded.tasks_json,
            updated_at = excluded.updated_at
        `
        ).run(wsId, JSON.stringify(cw.tasks), updatedAt);
      }

      if (Array.isArray(cw.members) && cw.members.length > 0) {
        db.prepare('DELETE FROM workspace_members WHERE workspace_id = ?').run(wsId);
        const insMember = db.prepare(
          'INSERT INTO workspace_members (id, workspace_id, member_name, role, color, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        cw.members.forEach((m: Record<string, unknown>, idx: number) => {
          if (!m) return;
          const mName = String(m.name || m.member_name || '').trim();
          if (!mName) return;
          const defaultMemberColor =
            mName === 'BUN'
              ? 'indigo'
              : mName === 'Rith'
                ? 'emerald'
                : mName === 'Hout'
                  ? 'amber'
                  : mName === 'Kun'
                    ? 'purple'
                    : PALETTE_KEYS[idx % PALETTE_KEYS.length];
          insMember.run(
            String(m.id || crypto.randomUUID()),
            wsId,
            mName,
            String(m.role || 'Contributor'),
            sanitizeColorKey(m.color, defaultMemberColor),
            String(m.createdAt || now)
          );
        });
      }

      if (Array.isArray(cw.folders) && cw.folders.length > 0) {
        const insFolder = db.prepare(
          `
          INSERT INTO folders (id, workspace_id, parent_id, name, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            parent_id = excluded.parent_id,
            name = excluded.name,
            updated_at = excluded.updated_at
        `
        );
        for (const f of cw.folders) {
          if (!f || !f.id || !f.name) continue;
          insFolder.run(
            String(f.id),
            wsId,
            f.parentId ? String(f.parentId) : null,
            String(f.name),
            String(f.createdAt || now),
            String(f.updatedAt || now)
          );
        }
      }

      if (Array.isArray(cw.notes) && cw.notes.length > 0) {
        const insNote = db.prepare(
          `
          INSERT INTO notes (id, workspace_id, folder_id, title, content, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            folder_id = excluded.folder_id,
            title = excluded.title,
            content = excluded.content,
            updated_at = excluded.updated_at
        `
        );
        for (const n of cw.notes) {
          if (!n || !n.id) continue;
          insNote.run(
            String(n.id),
            wsId,
            n.folderId ? String(n.folderId) : null,
            String(n.title || 'Untitled Note'),
            String(n.content || ''),
            String(n.createdAt || now),
            String(n.updatedAt || now)
          );
        }
      }

      if (Array.isArray(cw.files) && cw.files.length > 0) {
        const wsDirName = wsId.replace(/[^a-zA-Z0-9_-]/g, '_');
        const wsStorageDir = resolveSafeStoragePath(wsDirName);
        fs.mkdirSync(wsStorageDir, { recursive: true });

        const insFile = db.prepare(
          `
          INSERT INTO files (
            id, workspace_id, folder_id, name, mime_type, size, storage_key, storage_mode,
            is_chunked, chunk_count, drive_file_id, drive_folder_id, drive_web_view_link, drive_download_link,
            created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            folder_id = excluded.folder_id,
            name = excluded.name,
            storage_mode = excluded.storage_mode,
            is_chunked = excluded.is_chunked,
            chunk_count = excluded.chunk_count,
            drive_file_id = COALESCE(excluded.drive_file_id, files.drive_file_id),
            drive_folder_id = COALESCE(excluded.drive_folder_id, files.drive_folder_id),
            drive_web_view_link = COALESCE(excluded.drive_web_view_link, files.drive_web_view_link),
            drive_download_link = COALESCE(excluded.drive_download_link, files.drive_download_link),
            updated_at = excluded.updated_at
        `
        );

        for (const cf of cw.files) {
          if (!cf || !cf.id || !cf.name) continue;
          const fileId = String(cf.id);
          const fileName = String(cf.name);
          const storageMode =
            cf.storageMode === 'local'
              ? 'local'
              : cf.storageMode === 'drive'
                ? 'drive'
                : 'cloud';

          if (storageMode === 'drive') {
            const driveFileId = cf.driveFileId ? String(cf.driveFileId) : '';
            insFile.run(
              fileId,
              wsId,
              cf.folderId ? String(cf.folderId) : null,
              fileName,
              String(cf.mimeType || 'application/octet-stream'),
              typeof cf.size === 'number' ? cf.size : 0,
              `drive://${driveFileId || fileId}`,
              'drive',
              0,
              0,
              driveFileId || null,
              cf.driveFolderId ? String(cf.driveFolderId) : null,
              cf.driveWebViewLink ? String(cf.driveWebViewLink) : null,
              cf.driveDownloadLink ? String(cf.driveDownloadLink) : null,
              String(cf.createdAt || now),
              String(cf.updatedAt || now)
            );
            continue;
          }

          const hasText = typeof cf.textContent === 'string';
          const hasBase64 = typeof cf.base64Content === 'string';
          const isChunked = Boolean(cf.isChunked);
          if (!hasText && !hasBase64 && !isChunked) continue;

          const safeBaseName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storageKey = `${wsDirName}/${fileId}_${safeBaseName}`;
          try {
            if (hasText || hasBase64) {
              const destPath = resolveSafeStoragePath(storageKey);
              if (!fs.existsSync(destPath)) {
                if (hasBase64) {
                  fs.writeFileSync(
                    destPath,
                    Buffer.from(cf.base64Content, 'base64')
                  );
                } else if (hasText) {
                  fs.writeFileSync(destPath, cf.textContent, 'utf8');
                }
              }
            }
            const byteSize =
              typeof cf.size === 'number'
                ? cf.size
                : hasBase64
                  ? Buffer.from(cf.base64Content, 'base64').length
                  : hasText
                    ? Buffer.byteLength(cf.textContent, 'utf8')
                    : 0;
            insFile.run(
              fileId,
              wsId,
              cf.folderId ? String(cf.folderId) : null,
              fileName,
              String(cf.mimeType || 'text/plain'),
              byteSize,
              storageKey,
              storageMode,
              isChunked ? 1 : 0,
              Number(cf.chunkCount || 0),
              null,
              null,
              null,
              null,
              String(cf.createdAt || now),
              String(cf.updatedAt || now)
            );
          } catch {
            // ignore file restore error
          }
        }
      }
    }
  });

  restoreTx();
}

let lastFullHydrationMs = 0;
let inflightFullHydration: Promise<void> | null = null;
const lastWorkspaceHydrationMs = new Map<string, number>();

async function hydrateAllWorkspacesFromFirestore(force = false): Promise<void> {
  const now = Date.now();
  const minIntervalMs = IS_VERCEL ? 10_000 : 60_000;
  if (!force && lastFullHydrationMs > 0 && now - lastFullHydrationMs < minIntervalMs) {
    return;
  }
  if (inflightFullHydration) {
    return inflightFullHydration;
  }

  inflightFullHydration = (async () => {
    try {
      const fsDb = getServerFirestore();
      if (!fsDb) return;
      const regSnap = await getDoc(doc(fsDb, 'kitplan_meta', 'registry'));
      const ids: string[] = regSnap.exists() && Array.isArray(regSnap.data()?.workspaceIds)
        ? regSnap.data().workspaceIds.filter((x: unknown): x is string => typeof x === 'string')
        : ['ws-hospital-pharmacy'];
      if (!ids.includes('ws-hospital-pharmacy')) {
        ids.unshift('ws-hospital-pharmacy');
      }

      const snaps = await Promise.allSettled(
        ids.slice(0, 50).map((id) => getDoc(doc(fsDb, 'kitplan_workspaces', id)))
      );
      const docs: Array<Record<string, any>> = [];
      for (const s of snaps) {
        if (s.status === 'fulfilled' && s.value.exists()) {
          const data = s.value.data();
          if (data && typeof data.id === 'string') {
            docs.push(data);
            lastWorkspaceHydrationMs.set(data.id, Date.now());
          }
        }
      }
      if (docs.length > 0) {
        restoreWorkspacesIntoSqlite(docs);
      }
      lastFullHydrationMs = Date.now();
    } catch {
      // Ignore transient Firestore hydration failures on cold start
    } finally {
      inflightFullHydration = null;
    }
  })();

  return inflightFullHydration;
}

async function hydrateWorkspaceFromFirestoreIfNeeded(
  workspaceId: string
): Promise<void> {
  const cleanId = workspaceId.trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) return;

  const existing = db
    .prepare('SELECT id FROM workspaces WHERE id = ?')
    .get(cleanId);
  const lastMs = lastWorkspaceHydrationMs.get(cleanId) || 0;
  const stale = IS_VERCEL && Date.now() - lastMs > 8_000;

  if (existing && !stale) return;

  try {
    const fsDb = getServerFirestore();
    if (!fsDb) return;
    const snap = await getDoc(doc(fsDb, 'kitplan_workspaces', cleanId));
    lastWorkspaceHydrationMs.set(cleanId, Date.now());
    if (snap.exists()) {
      const data = snap.data();
      if (data && typeof data.id === 'string') {
        restoreWorkspacesIntoSqlite([data]);
      }
    }
  } catch {
    // Ignore transient Firestore read errors
  }
}

// Configure Multer for temporary upload processing before moving into safe workspace storage
const uploadTmpDir = path.resolve(DATA_DIR, 'tmp_uploads');
fs.mkdirSync(uploadTmpDir, { recursive: true });

const upload = multer({
  dest: uploadTmpDir,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB per file (local Node); Vercel enforces 4.5 MB gateway limit for multipart
    files: 30,
  },
});

// Lightweight in-memory sliding-window rate limiter for sensitive auth & creation routes
interface RateLimitEntry {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitEntry>();
let lastRateLimitPruneMs = Date.now();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function createRateLimiter(
  bucket: string,
  maxRequests: number,
  windowMs: number
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    // Periodically prune expired keys to keep serverless memory bounded
    if (now - lastRateLimitPruneMs > 60_000) {
      lastRateLimitPruneMs = now;
      for (const [k, entry] of rateLimitStore.entries()) {
        if (
          entry.timestamps.length === 0 ||
          now - entry.timestamps[entry.timestamps.length - 1] > 15 * 60_000
        ) {
          rateLimitStore.delete(k);
        }
      }
    }

    const key = `${bucket}:${getClientIp(req)}`;
    const existing = rateLimitStore.get(key) || { timestamps: [] };
    const recent = existing.timestamps.filter((t) => now - t < windowMs);

    if (recent.length >= maxRequests) {
      const oldestInWindow = recent[0];
      const retryAfterSec = Math.max(
        1,
        Math.ceil((windowMs - (now - oldestInWindow)) / 1000)
      );
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many attempts. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }

    recent.push(now);
    rateLimitStore.set(key, { timestamps: recent });
    next();
  };
}

function isScriptableMarkupFile(mimeType: string, filename: string): boolean {
  const lowerMime = (mimeType || '').toLowerCase();
  const lowerName = (filename || '').toLowerCase();
  return (
    lowerMime.includes('html') ||
    lowerMime.includes('svg') ||
    lowerMime.includes('xml') ||
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.htm') ||
    lowerName.endsWith('.svg') ||
    lowerName.endsWith('.xhtml')
  );
}

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // Ensure dynamic API responses are never cached by CDN/proxies and prevent MIME sniffing
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  const authRateLimit = createRateLimiter('auth', 25, 15 * 60 * 1000);
  const createWorkspaceRateLimit = createRateLimiter(
    'create-ws',
    15,
    15 * 60 * 1000
  );
  const restoreRateLimit = createRateLimiter('restore', 20, 5 * 60 * 1000);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      runtime: IS_VERCEL ? 'vercel-serverless' : 'node-server',
      defaultPasswordConfigured: Boolean(
        (process.env.DEFAULT_WORKSPACE_PASSWORD || '').trim()
      ),
      tokenSecretConfigured: Boolean(
        (process.env.KITPLAN_TOKEN_SECRET || '').trim()
      ),
    });
  });

  // Ensure serverless instances hydrate from Firestore on cold start or stale state
  app.use('/api/workspaces', async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (req.path === '/' || req.path === '') {
        await hydrateAllWorkspacesFromFirestore(false);
      } else {
        const seg = req.path.split('/').filter(Boolean)[0];
        if (seg) {
          await hydrateWorkspaceFromFirestoreIfNeeded(seg);
        }
      }
    } catch {
      // Never block request if Firestore warm-up fails
    }
    next();
  });

  // Middleware to enforce Bearer token authorization on protected workspace routes
  const requireWorkspaceAuth = (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const workspaceId = String(req.params.id || '');
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!token || !verifyWorkspaceToken(token, workspaceId)) {
      res.status(401).json({
        error: 'Workspace locked. Please enter the workspace password.',
      });
      return;
    }
    next();
  };

  // Helper: Build a cloud-serializable workspace snapshot for Firestore persistence
  const buildWorkspaceCloudBackup = (workspaceId: string) => {
    const ws = db
      .prepare(
        'SELECT id, name, description, color, password_hash, is_default, created_at, updated_at FROM workspaces WHERE id = ?'
      )
      .get(workspaceId) as
      | {
          id: string;
          name: string;
          description: string;
          color: string;
          password_hash: string;
          is_default: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!ws) return null;

    const members = db
      .prepare(
        'SELECT id, member_name AS name, role, color, created_at AS createdAt FROM workspace_members WHERE workspace_id = ? ORDER BY rowid ASC'
      )
      .all(workspaceId);

    const tasksRow = db
      .prepare(
        'SELECT tasks_json FROM workspace_tasks WHERE workspace_id = ?'
      )
      .get(workspaceId) as { tasks_json: string } | undefined;

    let tasks = ws.is_default === 1 ? getDefaultTasks() : [];
    if (tasksRow?.tasks_json) {
      try {
        tasks = JSON.parse(tasksRow.tasks_json);
      } catch {
        tasks = ws.is_default === 1 ? getDefaultTasks() : [];
      }
    }

    const folders = db
      .prepare(
        'SELECT id, parent_id AS parentId, name, created_at AS createdAt, updated_at AS updatedAt FROM folders WHERE workspace_id = ? ORDER BY name ASC'
      )
      .all(workspaceId);

    const notes = db
      .prepare(
        'SELECT id, folder_id AS folderId, title, content, created_at AS createdAt, updated_at AS updatedAt FROM notes WHERE workspace_id = ? ORDER BY updated_at DESC'
      )
      .all(workspaceId);

    const fileRows = db
      .prepare(
        `SELECT id, folder_id AS folderId, name, mime_type AS mimeType, size, storage_key AS storageKey, storage_mode AS storageMode,
                is_chunked AS isChunked, chunk_count AS chunkCount,
                drive_file_id AS driveFileId, drive_folder_id AS driveFolderId,
                drive_web_view_link AS driveWebViewLink, drive_download_link AS driveDownloadLink,
                created_at AS createdAt, updated_at AS updatedAt
         FROM files WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 100`
      )
      .all(workspaceId) as Array<{
      id: string;
      folderId: string | null;
      name: string;
      mimeType: string;
      size: number;
      storageKey: string;
      storageMode?: string;
      isChunked?: number;
      chunkCount?: number;
      driveFileId?: string | null;
      driveFolderId?: string | null;
      driveWebViewLink?: string | null;
      driveDownloadLink?: string | null;
      createdAt: string;
      updatedAt: string;
    }>;

    let cumulativeInlineBytes = 0;
    const files = fileRows.map((fr) => {
      const storageMode =
        fr.storageMode === 'local'
          ? 'local'
          : fr.storageMode === 'drive'
            ? 'drive'
            : 'cloud';

      if (storageMode === 'drive') {
        return {
          id: fr.id,
          folderId: fr.folderId,
          name: fr.name,
          mimeType: fr.mimeType,
          size: fr.size,
          storageMode: 'drive' as const,
          isCloudBacked: true,
          isChunked: false,
          chunkCount: 0,
          ...(fr.driveFileId ? { driveFileId: fr.driveFileId } : {}),
          ...(fr.driveFolderId ? { driveFolderId: fr.driveFolderId } : {}),
          ...(fr.driveWebViewLink ? { driveWebViewLink: fr.driveWebViewLink } : {}),
          ...(fr.driveDownloadLink ? { driveDownloadLink: fr.driveDownloadLink } : {}),
          createdAt: fr.createdAt,
          updatedAt: fr.updatedAt,
        };
      }

      let textContent: string | undefined;
      let base64Content: string | undefined;
      let isCloudBacked = false;
      let isChunked = Boolean(fr.isChunked);
      let chunkCount = Number(fr.chunkCount || 0);

      if (isEligibleForCloudBackup(fr.size, storageMode)) {
        const inlineLimitForExisting = !isChunked
          ? Math.max(CLOUD_INLINE_FILE_MAX_BYTES, 196608)
          : CLOUD_INLINE_FILE_MAX_BYTES;
        const fitsInline =
          !isChunked &&
          fr.size <= inlineLimitForExisting &&
          cumulativeInlineBytes + fr.size <= CLOUD_TOTAL_INLINE_MAX_BYTES;

        if (fitsInline) {
          try {
            const fullPath = resolveSafeStoragePath(fr.storageKey);
            if (fs.existsSync(fullPath)) {
              if (isTextFileForCloud(fr.mimeType, fr.name)) {
                textContent = fs.readFileSync(fullPath, 'utf8');
                cumulativeInlineBytes += Buffer.byteLength(textContent, 'utf8');
              } else {
                base64Content = fs.readFileSync(fullPath).toString('base64');
                cumulativeInlineBytes += Buffer.byteLength(base64Content, 'utf8');
              }
              isCloudBacked = true;
            }
          } catch {
            isCloudBacked = false;
          }
        } else {
          // Stored in Firestore /file_chunks subcollection (up to 10 MB)
          isChunked = true;
          chunkCount = chunkCount > 0 ? chunkCount : computeChunkCount(fr.size);
          isCloudBacked = true;
        }
      }

      return {
        id: fr.id,
        folderId: fr.folderId,
        name: fr.name,
        mimeType: fr.mimeType,
        size: fr.size,
        storageMode,
        isCloudBacked,
        isChunked,
        chunkCount,
        ...(textContent !== undefined ? { textContent } : {}),
        ...(base64Content !== undefined ? { base64Content } : {}),
        createdAt: fr.createdAt,
        updatedAt: fr.updatedAt,
      };
    });

    return {
      id: ws.id,
      name: ws.name,
      description: ws.description,
      color: sanitizeColorKey(ws.color, 'indigo'),
      passwordHash: ws.password_hash || '',
      isDefault: ws.is_default === 1,
      tasks,
      members,
      folders,
      notes,
      files,
      createdAt: ws.created_at,
      updatedAt: ws.updated_at,
    };
  };

  // Helper to resolve or create nested folders when uploading a directory tree
  const ensureNestedFolderPath = (
    workspaceId: string,
    baseFolderId: string | null,
    segments: string[],
    now: string,
    createdFolders: Array<{
      id: string;
      parentId: string | null;
      name: string;
      createdAt: string;
      updatedAt: string;
    }>
  ): string | null => {
    let currentParentId = baseFolderId;
    for (const seg of segments) {
      const cleanSeg = seg.trim();
      if (!cleanSeg) continue;
      const found = db
        .prepare(
          `
          SELECT id FROM folders
          WHERE workspace_id = ?
            AND name = ?
            AND ((parent_id IS NULL AND ? IS NULL) OR parent_id = ?)
        `
        )
        .get(workspaceId, cleanSeg, currentParentId, currentParentId) as
        | { id: string }
        | undefined;

      if (found) {
        currentParentId = found.id;
      } else {
        const newFolderId = crypto.randomUUID();
        db.prepare(
          `
          INSERT INTO folders (id, workspace_id, parent_id, name, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `
        ).run(
          newFolderId,
          workspaceId,
          currentParentId,
          cleanSeg,
          now,
          now
        );
        createdFolders.push({
          id: newFolderId,
          parentId: currentParentId,
          name: cleanSeg,
          createdAt: now,
          updatedAt: now,
        });
        currentParentId = newFolderId;
      }
    }
    return currentParentId;
  };

  // 1. GET /api/workspaces - List all workspaces for KitPlan Hub
  app.get('/api/workspaces', (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `
      SELECT
        w.id,
        w.name,
        w.description,
        w.color,
        w.password_hash,
        w.is_default,
        w.created_at,
        w.updated_at,
        (SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id = w.id) AS member_count,
        (SELECT COUNT(*) FROM files f WHERE f.workspace_id = w.id) AS file_count,
        (SELECT COUNT(*) FROM notes n WHERE n.workspace_id = w.id) AS note_count
      FROM workspaces w
      ORDER BY w.is_default DESC, w.created_at DESC
    `
      )
      .all() as Array<{
      id: string;
      name: string;
      description: string;
      color: string;
      password_hash: string;
      is_default: number;
      created_at: string;
      updated_at: string;
      member_count: number;
      file_count: number;
      note_count: number;
    }>;

    const envDefaultPass = (
      process.env.DEFAULT_WORKSPACE_PASSWORD || ''
    ).trim();

    const workspaces = rows.map((row) => {
      const members = db
        .prepare(
          'SELECT id, member_name, role, color FROM workspace_members WHERE workspace_id = ? ORDER BY rowid ASC'
        )
        .all(row.id);

      const requiresPasswordSetup =
        row.is_default === 1 && !envDefaultPass && !row.password_hash;

      return {
        id: row.id,
        name: row.name,
        description: row.description,
        color: sanitizeColorKey(row.color, 'indigo'),
        isDefault: row.is_default === 1,
        requiresPasswordSetup,
        memberCount: row.member_count,
        fileCount: row.file_count,
        noteCount: row.note_count,
        members,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });

    res.json({ workspaces });
  });

  // 2. POST /api/workspaces - Create a fresh, empty workspace with scrypt-hashed password and custom color
  app.post(
    '/api/workspaces',
    createWorkspaceRateLimit,
    (req: Request, res: Response) => {
      const name = String(req.body?.name || '').trim().slice(0, 200);
      const description = String(req.body?.description || '')
        .trim()
        .slice(0, 2000);
      const color = sanitizeColorKey(req.body?.color, 'indigo');
      const password = String(req.body?.password || '');
      const membersInput = Array.isArray(req.body?.members)
        ? req.body.members.slice(0, 50)
        : [];

      if (!name) {
        res.status(400).json({ error: 'Workspace name is required.' });
        return;
      }
      if (!password || password.length < 3 || password.length > 200) {
        res.status(400).json({
          error: 'Workspace password must be between 3 and 200 characters.',
        });
        return;
      }

    const id = `ws-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    const parsedMembers: Array<{ name: string; role: string; color: string }> =
      [];
    membersInput.forEach((raw: unknown, idx: number) => {
      if (typeof raw === 'string') {
        const mName = raw.trim();
        if (mName) {
          parsedMembers.push({
            name: mName,
            role: idx === 0 ? 'Lead' : 'Member',
            color: PALETTE_KEYS[idx % PALETTE_KEYS.length],
          });
        }
      } else if (raw && typeof raw === 'object') {
        const obj = raw as { name?: unknown; role?: unknown; color?: unknown };
        const mName = String(obj.name || '').trim();
        if (mName) {
          parsedMembers.push({
            name: mName,
            role: String(obj.role || (idx === 0 ? 'Lead' : 'Member')).trim(),
            color: sanitizeColorKey(
              obj.color,
              PALETTE_KEYS[idx % PALETTE_KEYS.length]
            ),
          });
        }
      }
    });

    const finalMembers =
      parsedMembers.length > 0
        ? parsedMembers
        : [{ name: 'Owner', role: 'Workspace Owner', color }];

    const createTx = db.transaction(() => {
      db.prepare(
        `
        INSERT INTO workspaces (id, name, description, color, password_hash, is_default, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?)
      `
      ).run(id, name, description, color, passwordHash, now, now);

      const insertMember = db.prepare(`
        INSERT INTO workspace_members (id, workspace_id, member_name, role, color, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const m of finalMembers) {
        insertMember.run(
          crypto.randomUUID(),
          id,
          m.name,
          m.role || 'Member',
          m.color,
          now
        );
      }

      db.prepare(
        `
        INSERT INTO workspace_tasks (workspace_id, tasks_json, updated_at)
        VALUES (?, ?, ?)
      `
      ).run(id, JSON.stringify([]), now);
    });

    createTx();

    const token = issueWorkspaceToken(id);
    res.status(201).json({
      workspaceId: id,
      token,
      cloudBackup: buildWorkspaceCloudBackup(id),
    });
    }
  );

  // 3. POST /api/workspaces/:id/claim-password - First-run password setup for default pre-seeded workspace
  app.post(
    '/api/workspaces/:id/claim-password',
    authRateLimit,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const password = String(req.body?.password || '');

      if (!password || password.length < 3 || password.length > 200) {
        res.status(400).json({
          error: 'Please choose a password between 3 and 200 characters.',
        });
        return;
      }

      const envDefaultPass = (
        process.env.DEFAULT_WORKSPACE_PASSWORD || ''
      ).trim();

      const row = db
        .prepare(
          'SELECT id, is_default, password_hash FROM workspaces WHERE id = ?'
        )
        .get(workspaceId) as
        | { id: string; is_default: number; password_hash: string }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      if (row.is_default !== 1 || envDefaultPass || row.password_hash) {
        res.status(403).json({
          error:
            'Workspace password has already been configured. Please unlock using the existing password.',
        });
        return;
      }

      const hashed = hashPassword(password);
      const result = db
        .prepare(
          `UPDATE workspaces SET password_hash = ?, updated_at = ? WHERE id = ? AND password_hash = ''`
        )
        .run(hashed, new Date().toISOString(), workspaceId);

      if (result.changes === 0) {
        res.status(403).json({
          error: 'Password was already claimed.',
        });
        return;
      }

      const token = issueWorkspaceToken(workspaceId);
      res.json({
        token,
        workspaceId,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 4. POST /api/workspaces/:id/unlock - Verify password and return signed Bearer token
  app.post(
    '/api/workspaces/:id/unlock',
    authRateLimit,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const password = String(req.body?.password || '');

      const row = db
        .prepare(
          'SELECT id, name, is_default, password_hash FROM workspaces WHERE id = ?'
        )
        .get(workspaceId) as
        | {
            id: string;
            name: string;
            is_default: number;
            password_hash: string;
          }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      const envDefaultPass = (
        process.env.DEFAULT_WORKSPACE_PASSWORD || ''
      ).trim();

      let isValid = false;
      // Configured DEFAULT_WORKSPACE_PASSWORD always takes strict precedence for the default workspace
      if (row.is_default === 1 && envDefaultPass) {
        isValid = verifyInputMatchesSecret(password, envDefaultPass);
      } else if (row.password_hash) {
        isValid = verifyPasswordHash(password, row.password_hash);
      } else {
        res.status(400).json({
          error:
            'No password claimed yet for this default workspace. Please set an initial password first.',
          requiresPasswordSetup: true,
        });
        return;
      }

      if (!isValid) {
        res.status(401).json({ error: 'Incorrect workspace password.' });
        return;
      }

      const token = issueWorkspaceToken(workspaceId);
      res.json({ token, workspaceId });
    }
  );

  // 4b. POST /api/workspaces/:id/delete - Verify workspace password and permanently delete workspace & stored files
  app.post(
    '/api/workspaces/:id/delete',
    authRateLimit,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const password = String(req.body?.password || '');

      if (!password) {
        res.status(400).json({
          error: 'Workspace password is required to delete this workspace.',
        });
        return;
      }

      const row = db
        .prepare(
          'SELECT id, name, is_default, password_hash FROM workspaces WHERE id = ?'
        )
        .get(workspaceId) as
        | {
            id: string;
            name: string;
            is_default: number;
            password_hash: string;
          }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      const envDefaultPass = (
        process.env.DEFAULT_WORKSPACE_PASSWORD || ''
      ).trim();

      let isValid = false;
      if (row.is_default === 1 && envDefaultPass) {
        isValid = verifyInputMatchesSecret(password, envDefaultPass);
      } else if (row.password_hash) {
        isValid = verifyPasswordHash(password, row.password_hash);
      } else {
        res.status(400).json({
          error:
            'No password has been set for this workspace yet. Please click the workspace card to claim a password first before deleting.',
        });
        return;
      }

      if (!isValid) {
        res.status(401).json({
          error: 'Incorrect workspace password. Deletion denied.',
        });
        return;
      }

    const filesToDelete = db
      .prepare('SELECT storage_key FROM files WHERE workspace_id = ?')
      .all(workspaceId) as Array<{ storage_key: string }>;

    for (const fileRow of filesToDelete) {
      try {
        const diskPath = resolveSafeStoragePath(fileRow.storage_key);
        if (fs.existsSync(diskPath)) {
          fs.unlinkSync(diskPath);
        }
      } catch {
        // ignore missing file cleanup error
      }
    }

    try {
      const wsDir = resolveSafeStoragePath(workspaceId);
      if (fs.existsSync(wsDir)) {
        fs.rmSync(wsDir, { recursive: true, force: true });
      }
    } catch {
      // ignore directory cleanup error
    }

      db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspaceId);
      res.json({ ok: true, deletedWorkspaceId: workspaceId, name: row.name });
    }
  );

  // 4c. PATCH /api/workspaces/:id - Update workspace name, description, color theme, or change password (protected)
  app.patch(
    '/api/workspaces/:id',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const ws = db
        .prepare(
          'SELECT id, name, description, color, password_hash, is_default, created_at, updated_at FROM workspaces WHERE id = ?'
        )
        .get(workspaceId) as
        | {
            id: string;
            name: string;
            description: string;
            color: string;
            password_hash: string;
            is_default: number;
            created_at: string;
            updated_at: string;
          }
        | undefined;

      if (!ws) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      const nextName =
        req.body?.name !== undefined
          ? String(req.body.name).trim().slice(0, 200)
          : ws.name;
      if (!nextName) {
        res.status(400).json({ error: 'Workspace name cannot be empty.' });
        return;
      }

      const nextDescription =
        req.body?.description !== undefined
          ? String(req.body.description).trim().slice(0, 2000)
          : ws.description;

      const nextColor =
        req.body?.color !== undefined
          ? sanitizeColorKey(req.body.color, ws.color || 'indigo')
          : sanitizeColorKey(ws.color, 'indigo');

      let nextPasswordHash = ws.password_hash;
      const newPassword =
        req.body?.newPassword !== undefined
          ? String(req.body.newPassword)
          : '';
      const currentPassword =
        req.body?.currentPassword !== undefined
          ? String(req.body.currentPassword)
          : '';

      if (newPassword) {
        if (newPassword.length < 3 || newPassword.length > 200) {
          res.status(400).json({
            error: 'New password must be between 3 and 200 characters long.',
          });
          return;
        }

        const envDefaultPass = (
          process.env.DEFAULT_WORKSPACE_PASSWORD || ''
        ).trim();

        if (ws.is_default === 1 && envDefaultPass) {
          res.status(400).json({
            error:
              'This starter workspace password is managed by the DEFAULT_WORKSPACE_PASSWORD environment variable. Update it in your Vercel deployment settings.',
          });
          return;
        }

        if (ws.password_hash) {
          if (
            !currentPassword ||
            !verifyPasswordHash(currentPassword, ws.password_hash)
          ) {
            res.status(401).json({
              error: 'Current workspace password is incorrect.',
            });
            return;
          }
        }

        nextPasswordHash = hashPassword(newPassword);
      }

      const now = new Date().toISOString();
      db.prepare(
        `
        UPDATE workspaces
        SET name = ?, description = ?, color = ?, password_hash = ?, updated_at = ?
        WHERE id = ?
      `
      ).run(
        nextName,
        nextDescription,
        nextColor,
        nextPasswordHash,
        now,
        workspaceId
      );

      if (Array.isArray(req.body?.members)) {
        const updateMemberById = db.prepare(
          'UPDATE workspace_members SET color = ?, role = COALESCE(?, role) WHERE id = ? AND workspace_id = ?'
        );
        const updateMemberByName = db.prepare(
          'UPDATE workspace_members SET color = ?, role = COALESCE(?, role) WHERE LOWER(member_name) = LOWER(?) AND workspace_id = ?'
        );
        for (const m of req.body.members) {
          if (!m || typeof m !== 'object') continue;
          const mColor = sanitizeColorKey(m.color, 'indigo');
          const mRole =
            typeof m.role === 'string' && m.role.trim() ? m.role.trim() : null;
          if (typeof m.id === 'string' && m.id.trim()) {
            const info = updateMemberById.run(
              mColor,
              mRole,
              m.id.trim(),
              workspaceId
            );
            if (info.changes === 0 && typeof m.name === 'string' && m.name.trim()) {
              updateMemberByName.run(mColor, mRole, m.name.trim(), workspaceId);
            }
          } else if (typeof m.name === 'string' && m.name.trim()) {
            updateMemberByName.run(mColor, mRole, m.name.trim(), workspaceId);
          }
        }
      }

      const updatedMembers = db
        .prepare(
          'SELECT id, member_name AS name, role, color, created_at AS createdAt FROM workspace_members WHERE workspace_id = ? ORDER BY rowid ASC'
        )
        .all(workspaceId);

      res.json({
        ok: true,
        passwordChanged: Boolean(newPassword),
        workspace: {
          id: ws.id,
          name: nextName,
          description: nextDescription,
          color: nextColor,
          isDefault: ws.is_default === 1,
          createdAt: ws.created_at,
          updatedAt: now,
        },
        members: updatedMembers,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 5. GET /api/workspaces/:id - Load full workspace data (protected)
  app.get(
    '/api/workspaces/:id',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const ws = db
        .prepare(
          'SELECT id, name, description, color, is_default, created_at, updated_at FROM workspaces WHERE id = ?'
        )
        .get(workspaceId) as
        | {
            id: string;
            name: string;
            description: string;
            color: string;
            is_default: number;
            created_at: string;
            updated_at: string;
          }
        | undefined;

      if (!ws) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      const members = db
        .prepare(
          'SELECT id, member_name AS name, role, color, created_at AS createdAt FROM workspace_members WHERE workspace_id = ? ORDER BY rowid ASC'
        )
        .all(workspaceId);

      const tasksRow = db
        .prepare(
          'SELECT tasks_json FROM workspace_tasks WHERE workspace_id = ?'
        )
        .get(workspaceId) as { tasks_json: string } | undefined;

      let tasks = ws.is_default === 1 ? getDefaultTasks() : [];
      if (tasksRow?.tasks_json) {
        try {
          tasks = JSON.parse(tasksRow.tasks_json);
        } catch {
          tasks = ws.is_default === 1 ? getDefaultTasks() : [];
        }
      }

      const folders = db
        .prepare(
          'SELECT id, parent_id AS parentId, name, created_at AS createdAt, updated_at AS updatedAt FROM folders WHERE workspace_id = ? ORDER BY name ASC'
        )
        .all(workspaceId);

      const rawFiles = db
        .prepare(
          `SELECT id, folder_id AS folderId, name, mime_type AS mimeType, size, storage_key AS storageKey,
                  storage_mode AS storageMode, is_chunked AS isChunked, chunk_count AS chunkCount,
                  drive_file_id AS driveFileId, drive_folder_id AS driveFolderId,
                  drive_web_view_link AS driveWebViewLink, drive_download_link AS driveDownloadLink,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM files WHERE workspace_id = ? ORDER BY name ASC`
        )
        .all(workspaceId) as Array<{
        id: string;
        folderId: string | null;
        name: string;
        mimeType: string;
        size: number;
        storageKey: string;
        storageMode?: string;
        isChunked?: number;
        chunkCount?: number;
        driveFileId?: string | null;
        driveFolderId?: string | null;
        driveWebViewLink?: string | null;
        driveDownloadLink?: string | null;
        createdAt: string;
        updatedAt: string;
      }>;

      const files = rawFiles.map((f) => {
        const storageMode =
          f.storageMode === 'local'
            ? 'local'
            : f.storageMode === 'drive'
              ? 'drive'
              : 'cloud';
        let hasLocalBinary = false;
        if (storageMode !== 'drive') {
          try {
            hasLocalBinary = fs.existsSync(resolveSafeStoragePath(f.storageKey));
          } catch {
            hasLocalBinary = false;
          }
        }
        return {
          id: f.id,
          folderId: f.folderId,
          name: f.name,
          mimeType: f.mimeType,
          size: f.size,
          storageMode,
          isCloudBacked: isEligibleForCloudBackup(f.size, storageMode),
          isChunked: Boolean(f.isChunked),
          chunkCount: Number(f.chunkCount || 0),
          hasLocalBinary,
          driveFileId: f.driveFileId || null,
          driveFolderId: f.driveFolderId || null,
          driveWebViewLink: f.driveWebViewLink || null,
          driveDownloadLink: f.driveDownloadLink || null,
          createdAt: f.createdAt,
          updatedAt: f.updatedAt,
        };
      });

      const notes = db
        .prepare(
          'SELECT id, folder_id AS folderId, title, content, created_at AS createdAt, updated_at AS updatedAt FROM notes WHERE workspace_id = ? ORDER BY updated_at DESC'
        )
        .all(workspaceId);

      res.json({
        workspace: {
          id: ws.id,
          name: ws.name,
          description: ws.description,
          color: sanitizeColorKey(ws.color, 'indigo'),
          isDefault: ws.is_default === 1,
          createdAt: ws.created_at,
          updatedAt: ws.updated_at,
        },
        members,
        tasks,
        folders,
        files,
        notes,
      });
    }
  );

  // Cloud Sync Restore Endpoint: Triggers authoritative server-side Firestore hydration
  // (never accepts untrusted client-supplied workspace payloads or password hashes)
  app.post(
    '/api/cloud-sync/restore',
    restoreRateLimit,
    async (_req: Request, res: Response) => {
      await hydrateAllWorkspacesFromFirestore(true);
      res.json({ ok: true, hydratedFrom: 'firestore' });
    }
  );

  // GET /api/workspaces/:id/cloud-backup - Return full cloud backup payload for syncing to Firestore
  app.get(
    '/api/workspaces/:id/cloud-backup',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const backup = buildWorkspaceCloudBackup(workspaceId);
      if (!backup) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }
      res.json({ cloudBackup: backup });
    }
  );

  // 6. PUT /api/workspaces/:id/tasks - Persist project planner tasks to database
  app.put(
    '/api/workspaces/:id/tasks',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const tasks = req.body?.tasks;
      if (!Array.isArray(tasks)) {
        res.status(400).json({ error: 'Invalid tasks array.' });
        return;
      }
      const now = new Date().toISOString();
      db.prepare(
        `
        INSERT INTO workspace_tasks (workspace_id, tasks_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(workspace_id) DO UPDATE SET tasks_json = excluded.tasks_json, updated_at = excluded.updated_at
      `
      ).run(workspaceId, JSON.stringify(tasks), now);

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.json({
        ok: true,
        updatedAt: now,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 7. POST, PATCH & DELETE /api/workspaces/:id/members - Manage workspace members and their custom colors
  app.post(
    '/api/workspaces/:id/members',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const name = String(req.body?.name || '').trim();
      const role = String(req.body?.role || 'Contributor').trim();

      if (!name) {
        res.status(400).json({ error: 'Member name or email is required.' });
        return;
      }

      const duplicate = db
        .prepare(
          'SELECT id FROM workspace_members WHERE workspace_id = ? AND LOWER(member_name) = LOWER(?)'
        )
        .get(workspaceId, name);
      if (duplicate) {
        res.status(400).json({
          error: `A member named "${name}" already exists in this workspace.`,
        });
        return;
      }

      const countRow = db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM workspace_members WHERE workspace_id = ?'
        )
        .get(workspaceId) as { cnt: number };

      const autoColor =
        PALETTE_KEYS[(countRow?.cnt || 0) % PALETTE_KEYS.length];
      const color = sanitizeColorKey(req.body?.color, autoColor);

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `
        INSERT INTO workspace_members (id, workspace_id, member_name, role, color, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `
      ).run(id, workspaceId, name, role || 'Contributor', color, now);

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      const members = db
        .prepare(
          'SELECT id, member_name AS name, role, color, created_at AS createdAt FROM workspace_members WHERE workspace_id = ? ORDER BY rowid ASC'
        )
        .all(workspaceId);

      res.status(201).json({
        members,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  app.patch(
    '/api/workspaces/:id/members/:memberId',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const memberId = String(req.params.memberId || '');

      let existing = db
        .prepare(
          'SELECT id, member_name, role, color FROM workspace_members WHERE id = ? AND workspace_id = ?'
        )
        .get(memberId, workspaceId) as
        | { id: string; member_name: string; role: string; color: string }
        | undefined;

      if (!existing) {
        const fallbackName = String(
          req.body?.currentName || req.body?.name || memberId
        ).trim();
        if (fallbackName) {
          existing = db
            .prepare(
              'SELECT id, member_name, role, color FROM workspace_members WHERE workspace_id = ? AND LOWER(member_name) = LOWER(?)'
            )
            .get(workspaceId, fallbackName) as
            | { id: string; member_name: string; role: string; color: string }
            | undefined;
        }
      }

      if (!existing) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }

      const nextName =
        req.body?.name !== undefined
          ? String(req.body.name).trim() || existing.member_name
          : existing.member_name;
      const nextRole =
        req.body?.role !== undefined
          ? String(req.body.role).trim() || existing.role
          : existing.role;
      const nextColor =
        req.body?.color !== undefined
          ? sanitizeColorKey(req.body.color, existing.color || 'indigo')
          : sanitizeColorKey(existing.color, 'indigo');

      const now = new Date().toISOString();
      db.prepare(
        'UPDATE workspace_members SET member_name = ?, role = ?, color = ? WHERE id = ? AND workspace_id = ?'
      ).run(nextName, nextRole, nextColor, existing.id, workspaceId);

      let updatedTasks: unknown[] | undefined;
      if (nextName !== existing.member_name) {
        const tasksRow = db
          .prepare(
            'SELECT tasks_json FROM workspace_tasks WHERE workspace_id = ?'
          )
          .get(workspaceId) as { tasks_json: string } | undefined;
        if (tasksRow?.tasks_json) {
          try {
            const parsed = JSON.parse(tasksRow.tasks_json);
            if (Array.isArray(parsed)) {
              updatedTasks = parsed.map((t: { assignees?: string[] }) => ({
                ...t,
                assignees: Array.isArray(t.assignees)
                  ? t.assignees.map((a) =>
                      a === existing!.member_name ? nextName : a
                    )
                  : [],
              }));
              db.prepare(
                'UPDATE workspace_tasks SET tasks_json = ?, updated_at = ? WHERE workspace_id = ?'
              ).run(JSON.stringify(updatedTasks), now, workspaceId);
            }
          } catch {
            // ignore parse error
          }
        }
      }

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      const members = db
        .prepare(
          'SELECT id, member_name AS name, role, color, created_at AS createdAt FROM workspace_members WHERE workspace_id = ? ORDER BY rowid ASC'
        )
        .all(workspaceId);

      res.json({
        members,
        tasks: updatedTasks,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  app.delete(
    '/api/workspaces/:id/members/:memberId',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const memberId = String(req.params.memberId || '');

      const countRow = db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM workspace_members WHERE workspace_id = ?'
        )
        .get(workspaceId) as { cnt: number };

      if (countRow.cnt <= 1) {
        res
          .status(400)
          .json({ error: 'Workspace must have at least one member.' });
        return;
      }

      const targetMember = db
        .prepare(
          'SELECT id, member_name FROM workspace_members WHERE id = ? AND workspace_id = ?'
        )
        .get(memberId, workspaceId) as
        | { id: string; member_name: string }
        | undefined;

      db.prepare(
        'DELETE FROM workspace_members WHERE id = ? AND workspace_id = ?'
      ).run(memberId, workspaceId);

      const members = db
        .prepare(
          'SELECT id, member_name AS name, role, color, created_at AS createdAt FROM workspace_members WHERE workspace_id = ? ORDER BY rowid ASC'
        )
        .all(workspaceId) as Array<{
        id: string;
        name: string;
        role: string;
        color: string;
        createdAt: string;
      }>;

      const now = new Date().toISOString();
      let updatedTasks: unknown[] | undefined;

      if (targetMember) {
        const deletedName = targetMember.member_name;
        const fallbackName = members[0]?.name || '';
        const tasksRow = db
          .prepare(
            'SELECT tasks_json FROM workspace_tasks WHERE workspace_id = ?'
          )
          .get(workspaceId) as { tasks_json: string } | undefined;

        if (tasksRow?.tasks_json) {
          try {
            const parsed = JSON.parse(tasksRow.tasks_json);
            if (Array.isArray(parsed)) {
              updatedTasks = parsed.map((t: { assignees?: string[] }) => {
                const filtered = Array.isArray(t.assignees)
                  ? t.assignees.filter((a) => a !== deletedName)
                  : [];
                return {
                  ...t,
                  assignees:
                    filtered.length > 0
                      ? filtered
                      : fallbackName
                        ? [fallbackName]
                        : [],
                };
              });
              db.prepare(
                'UPDATE workspace_tasks SET tasks_json = ?, updated_at = ? WHERE workspace_id = ?'
              ).run(JSON.stringify(updatedTasks), now, workspaceId);
            }
          } catch {
            // ignore parse error
          }
        }
      }

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.json({
        members,
        tasks: updatedTasks,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 8. Folders CRUD (Nested folders support)
  app.post(
    '/api/workspaces/:id/folders',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const name = String(req.body?.name || '').trim();
      const parentId = req.body?.parentId ? String(req.body.parentId) : null;

      if (!name) {
        res.status(400).json({ error: 'Folder name is required.' });
        return;
      }

      if (parentId) {
        const parentExists = db
          .prepare('SELECT id FROM folders WHERE id = ? AND workspace_id = ?')
          .get(parentId, workspaceId);
        if (!parentExists) {
          res.status(400).json({ error: 'Parent folder not found.' });
          return;
        }
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `
        INSERT INTO folders (id, workspace_id, parent_id, name, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `
      ).run(id, workspaceId, parentId, name, now, now);

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.status(201).json({
        folder: {
          id,
          parentId,
          name,
          createdAt: now,
          updatedAt: now,
        },
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  app.patch(
    '/api/workspaces/:id/folders/:folderId',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const folderId = String(req.params.folderId || '');

      const existing = db
        .prepare(
          'SELECT id, name, parent_id FROM folders WHERE id = ? AND workspace_id = ?'
        )
        .get(folderId, workspaceId) as
        | { id: string; name: string; parent_id: string | null }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Folder not found.' });
        return;
      }

      const nextName =
        req.body?.name !== undefined
          ? String(req.body.name).trim() || existing.name
          : existing.name;
      const nextParentId =
        req.body?.parentId !== undefined
          ? req.body.parentId
            ? String(req.body.parentId)
            : null
          : existing.parent_id;

      if (nextParentId) {
        if (nextParentId === folderId) {
          res
            .status(400)
            .json({ error: 'Cannot move a folder inside itself.' });
          return;
        }
        let cursor: string | null = nextParentId;
        while (cursor) {
          if (cursor === folderId) {
            res.status(400).json({
              error: 'Cannot move a folder inside its own subfolder.',
            });
            return;
          }
          const parentRow = db
            .prepare(
              'SELECT parent_id FROM folders WHERE id = ? AND workspace_id = ?'
            )
            .get(cursor, workspaceId) as
            | { parent_id: string | null }
            | undefined;
          cursor = parentRow?.parent_id || null;
        }
      }

      const now = new Date().toISOString();
      db.prepare(
        'UPDATE folders SET name = ?, parent_id = ?, updated_at = ? WHERE id = ? AND workspace_id = ?'
      ).run(nextName, nextParentId, now, folderId, workspaceId);

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.json({
        folder: {
          id: folderId,
          name: nextName,
          parentId: nextParentId,
          updatedAt: now,
        },
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  app.delete(
    '/api/workspaces/:id/folders/:folderId',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const folderId = String(req.params.folderId || '');

      const allFolders = db
        .prepare(
          'SELECT id, parent_id FROM folders WHERE workspace_id = ?'
        )
        .all(workspaceId) as Array<{ id: string; parent_id: string | null }>;

      const toDeleteIds = new Set<string>([folderId]);
      let added = true;
      while (added) {
        added = false;
        for (const f of allFolders) {
          if (f.parent_id && toDeleteIds.has(f.parent_id) && !toDeleteIds.has(f.id)) {
            toDeleteIds.add(f.id);
            added = true;
          }
        }
      }

      const folderIdList = Array.from(toDeleteIds);
      for (const fId of folderIdList) {
        const filesInFolder = db
          .prepare(
            'SELECT id, storage_key, storage_mode FROM files WHERE workspace_id = ? AND folder_id = ?'
          )
          .all(workspaceId, fId) as Array<{
          id: string;
          storage_key: string;
          storage_mode?: string;
        }>;

        for (const fileRow of filesInFolder) {
          if (fileRow.storage_mode !== 'drive') {
            try {
              const filePath = resolveSafeStoragePath(fileRow.storage_key);
              if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
            } catch {
              // ignore unlink errors
            }
          }
          db.prepare('DELETE FROM files WHERE id = ? AND workspace_id = ?').run(
            fileRow.id,
            workspaceId
          );
        }

        db.prepare(
          'DELETE FROM notes WHERE workspace_id = ? AND folder_id = ?'
        ).run(workspaceId, fId);
      }

      db.prepare('DELETE FROM folders WHERE id = ? AND workspace_id = ?').run(
        folderId,
        workspaceId
      );

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        workspaceId
      );

      res.json({
        ok: true,
        deletedFolderIds: folderIdList,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 9. Built-in Note Editor CRUD
  app.post(
    '/api/workspaces/:id/notes',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const title = String(req.body?.title || 'Untitled Note').trim();
      const content = String(req.body?.content || '');
      const folderId = req.body?.folderId ? String(req.body.folderId) : null;

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      db.prepare(
        `
        INSERT INTO notes (id, workspace_id, folder_id, title, content, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `
      ).run(id, workspaceId, folderId, title || 'Untitled Note', content, now, now);

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.status(201).json({
        note: {
          id,
          folderId,
          title: title || 'Untitled Note',
          content,
          createdAt: now,
          updatedAt: now,
        },
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  app.put(
    '/api/workspaces/:id/notes/:noteId',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const noteId = String(req.params.noteId || '');

      const existing = db
        .prepare(
          'SELECT id, title, content, folder_id, created_at FROM notes WHERE id = ? AND workspace_id = ?'
        )
        .get(noteId, workspaceId) as
        | {
            id: string;
            title: string;
            content: string;
            folder_id: string | null;
            created_at: string;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Note not found.' });
        return;
      }

      const nextTitle =
        req.body?.title !== undefined
          ? String(req.body.title).trim() || 'Untitled Note'
          : existing.title;
      const nextContent =
        req.body?.content !== undefined
          ? String(req.body.content)
          : existing.content;
      const nextFolderId =
        req.body?.folderId !== undefined
          ? req.body.folderId
            ? String(req.body.folderId)
            : null
          : existing.folder_id;

      const now = new Date().toISOString();
      db.prepare(
        `
        UPDATE notes
        SET title = ?, content = ?, folder_id = ?, updated_at = ?
        WHERE id = ? AND workspace_id = ?
      `
      ).run(nextTitle, nextContent, nextFolderId, now, noteId, workspaceId);

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.json({
        note: {
          id: noteId,
          folderId: nextFolderId,
          title: nextTitle,
          content: nextContent,
          createdAt: existing.created_at,
          updatedAt: now,
        },
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  app.delete(
    '/api/workspaces/:id/notes/:noteId',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const noteId = String(req.params.noteId || '');

      db.prepare('DELETE FROM notes WHERE id = ? AND workspace_id = ?').run(
        noteId,
        workspaceId
      );

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        workspaceId
      );

      res.json({
        ok: true,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 10. Universal File Upload (Any file type + nested folder paths)
  app.post(
    '/api/workspaces/:id/files/upload',
    requireWorkspaceAuth,
    upload.array('files', 30),
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const targetFolderId = req.body?.folderId
        ? String(req.body.folderId)
        : null;

      let relativePaths: string[] = [];
      if (req.body?.relativePaths) {
        try {
          relativePaths = JSON.parse(String(req.body.relativePaths));
        } catch {
          relativePaths = [];
        }
      }

      let preservedIds: string[] = [];
      if (req.body?.preservedIds) {
        try {
          preservedIds = JSON.parse(String(req.body.preservedIds));
        } catch {
          preservedIds = [];
        }
      }

      const uploadedFiles = (req.files as Express.Multer.File[]) || [];
      if (uploadedFiles.length === 0) {
        res.status(400).json({ error: 'No files provided.' });
        return;
      }

      const wsDirName = workspaceId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const wsStorageDir = resolveSafeStoragePath(wsDirName);
      fs.mkdirSync(wsStorageDir, { recursive: true });

      const requestedStorageMode: 'cloud' | 'local' =
        req.body?.storageMode === 'local' ? 'local' : 'cloud';
      const isHydrationOnly = preservedIds.length > 0;

      if (requestedStorageMode === 'cloud' && !isHydrationOnly) {
        const oversized = uploadedFiles.find(
          (f) => (f.size || 0) > CLOUD_CHUNKED_FILE_MAX_BYTES
        );
        if (oversized) {
          for (const f of uploadedFiles) {
            try {
              fs.unlinkSync(f.path);
            } catch {
              // ignore temp cleanup error
            }
          }
          res.status(400).json({
            error: `"${path.basename(oversized.originalname || 'file')}" exceeds the 10 MB Cloud storage limit. Please select Google Drive or Local storage.`,
          });
          return;
        }
      }

      const now = new Date().toISOString();
      const createdFiles: Array<{
        id: string;
        folderId: string | null;
        name: string;
        mimeType: string;
        size: number;
        storageMode: 'cloud' | 'local';
        isCloudBacked: boolean;
        isChunked: boolean;
        chunkCount: number;
        hasLocalBinary: boolean;
        createdAt: string;
        updatedAt: string;
      }> = [];
      const createdFolders: Array<{
        id: string;
        parentId: string | null;
        name: string;
        createdAt: string;
        updatedAt: string;
      }> = [];

      for (let i = 0; i < uploadedFiles.length; i++) {
        const f = uploadedFiles[i];
        const relPath = relativePaths[i] || '';
        const parts = relPath
          .split('/')
          .map((p) => p.trim())
          .filter(Boolean);

        let finalFolderId = targetFolderId;
        let finalFileName = path.basename(f.originalname || 'file');

        if (parts.length > 1) {
          const folderSegments = parts.slice(0, -1);
          finalFileName = parts[parts.length - 1] || finalFileName;
          finalFolderId = ensureNestedFolderPath(
            workspaceId,
            targetFolderId,
            folderSegments,
            now,
            createdFolders
          );
        }

        const candidateId =
          typeof preservedIds[i] === 'string' &&
          /^[a-zA-Z0-9_-]{4,64}$/.test(preservedIds[i])
            ? preservedIds[i]
            : '';
        const fileId = candidateId || crypto.randomUUID();
        const safeBaseName = finalFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storageKey = `${wsDirName}/${fileId}_${safeBaseName}`;
        const destPath = resolveSafeStoragePath(storageKey);

        fs.copyFileSync(f.path, destPath);
        try {
          fs.unlinkSync(f.path);
        } catch {
          // ignore temp cleanup error
        }

        const mimeType = f.mimetype || 'application/octet-stream';
        const size = f.size || 0;
        const canBackInCloud = isEligibleForCloudBackup(size, requestedStorageMode);
        const effectiveStorageMode: 'cloud' | 'local' = canBackInCloud
          ? 'cloud'
          : 'local';
        const isChunked =
          effectiveStorageMode === 'cloud' && size > CLOUD_INLINE_FILE_MAX_BYTES;
        const chunkCount = isChunked ? computeChunkCount(size) : 0;

        db.prepare(
          `
          INSERT INTO files (
            id, workspace_id, folder_id, name, mime_type, size, storage_key, storage_mode,
            is_chunked, chunk_count, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            folder_id = excluded.folder_id,
            name = excluded.name,
            mime_type = excluded.mime_type,
            size = excluded.size,
            storage_key = excluded.storage_key,
            storage_mode = excluded.storage_mode,
            is_chunked = excluded.is_chunked,
            chunk_count = excluded.chunk_count,
            updated_at = excluded.updated_at
        `
        ).run(
          fileId,
          workspaceId,
          finalFolderId,
          finalFileName,
          mimeType,
          size,
          storageKey,
          effectiveStorageMode,
          isChunked ? 1 : 0,
          chunkCount,
          now,
          now
        );

        createdFiles.push({
          id: fileId,
          folderId: finalFolderId,
          name: finalFileName,
          mimeType,
          size,
          storageMode: effectiveStorageMode,
          isCloudBacked: canBackInCloud,
          isChunked,
          chunkCount,
          hasLocalBinary: true,
          createdAt: now,
          updatedAt: now,
        });
      }

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.status(201).json({
        files: createdFiles,
        folders: createdFolders,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 10a. Register Cloud-chunked or Local file metadata without sending large binary through Vercel 4.5 MB gateway
  app.post(
    '/api/workspaces/:id/files/register-metadata',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const targetFolderId = req.body?.folderId
        ? String(req.body.folderId)
        : null;
      const requestedStorageMode: 'cloud' | 'local' =
        req.body?.storageMode === 'local' ? 'local' : 'cloud';
      const rawItems = Array.isArray(req.body?.files) ? req.body.files : [];

      if (rawItems.length === 0) {
        res.status(400).json({ error: 'No file metadata entries provided.' });
        return;
      }

      if (requestedStorageMode === 'cloud') {
        const oversized = rawItems.find(
          (item: { size?: unknown }) =>
            Number(item?.size || 0) > CLOUD_CHUNKED_FILE_MAX_BYTES
        );
        if (oversized) {
          res.status(400).json({
            error: `"${path.basename(String(oversized.name || 'file'))}" exceeds the 10 MB Cloud storage limit. Please select Google Drive or Local storage.`,
          });
          return;
        }
      }

      const wsDirName = workspaceId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const now = new Date().toISOString();
      const createdFiles: Array<{
        id: string;
        folderId: string | null;
        name: string;
        mimeType: string;
        size: number;
        storageMode: 'cloud' | 'local';
        isCloudBacked: boolean;
        isChunked: boolean;
        chunkCount: number;
        hasLocalBinary: boolean;
        createdAt: string;
        updatedAt: string;
      }> = [];
      const createdFolders: Array<{
        id: string;
        parentId: string | null;
        name: string;
        createdAt: string;
        updatedAt: string;
      }> = [];

      for (const raw of rawItems) {
        if (!raw || typeof raw !== 'object') continue;
        const relPath = String(raw.relativePath || '');
        const parts = relPath
          .split('/')
          .map((p) => p.trim())
          .filter(Boolean);

        let finalFolderId = targetFolderId;
        let finalFileName = path.basename(String(raw.name || 'file'));
        if (parts.length > 1) {
          const folderSegments = parts.slice(0, -1);
          finalFileName = parts[parts.length - 1] || finalFileName;
          finalFolderId = ensureNestedFolderPath(
            workspaceId,
            targetFolderId,
            folderSegments,
            now,
            createdFolders
          );
        }

        const candidateId =
          typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(raw.id)
            ? raw.id
            : '';
        const fileId = candidateId || crypto.randomUUID();
        const safeBaseName = finalFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storageKey = `${wsDirName}/${fileId}_${safeBaseName}`;
        const mimeType = String(raw.mimeType || 'application/octet-stream');
        const size = Math.max(0, Number(raw.size || 0));
        const canBackInCloud = isEligibleForCloudBackup(
          size,
          requestedStorageMode
        );
        const effectiveStorageMode: 'cloud' | 'local' = canBackInCloud
          ? 'cloud'
          : 'local';
        const isChunked = effectiveStorageMode === 'cloud';
        const chunkCount = isChunked ? computeChunkCount(size) : 0;

        db.prepare(
          `
          INSERT INTO files (
            id, workspace_id, folder_id, name, mime_type, size, storage_key, storage_mode,
            is_chunked, chunk_count, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            folder_id = excluded.folder_id,
            name = excluded.name,
            mime_type = excluded.mime_type,
            size = excluded.size,
            storage_key = excluded.storage_key,
            storage_mode = excluded.storage_mode,
            is_chunked = excluded.is_chunked,
            chunk_count = excluded.chunk_count,
            updated_at = excluded.updated_at
        `
        ).run(
          fileId,
          workspaceId,
          finalFolderId,
          finalFileName,
          mimeType,
          size,
          storageKey,
          effectiveStorageMode,
          isChunked ? 1 : 0,
          chunkCount,
          now,
          now
        );

        let hasLocalBinary = false;
        try {
          hasLocalBinary = fs.existsSync(resolveSafeStoragePath(storageKey));
        } catch {
          hasLocalBinary = false;
        }

        createdFiles.push({
          id: fileId,
          folderId: finalFolderId,
          name: finalFileName,
          mimeType,
          size,
          storageMode: effectiveStorageMode,
          isCloudBacked: canBackInCloud,
          isChunked,
          chunkCount,
          hasLocalBinary,
          createdAt: now,
          updatedAt: now,
        });
      }

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.status(201).json({
        files: createdFiles,
        folders: createdFolders,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 10b. Register a Google Drive uploaded file inside the workspace
  app.post(
    '/api/workspaces/:id/files/register-drive',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const name = String(req.body?.name || '').trim();
      const mimeType = String(
        req.body?.mimeType || 'application/octet-stream'
      ).trim();
      const size = Number(req.body?.size || 0);
      const folderId = req.body?.folderId ? String(req.body.folderId) : null;
      const driveFileId = String(req.body?.driveFileId || '').trim();
      const driveFolderId = req.body?.driveFolderId
        ? String(req.body.driveFolderId).trim()
        : null;
      const driveWebViewLink = req.body?.driveWebViewLink
        ? String(req.body.driveWebViewLink).trim()
        : null;
      const driveDownloadLink = req.body?.driveDownloadLink
        ? String(req.body.driveDownloadLink).trim()
        : null;

      if (!name || !driveFileId) {
        res.status(400).json({
          error: 'File name and Google Drive file ID are required.',
        });
        return;
      }

      const fileId = crypto.randomUUID();
      const now = new Date().toISOString();
      const storageKey = `drive://${driveFileId}`;

      db.prepare(
        `
        INSERT INTO files (
          id, workspace_id, folder_id, name, mime_type, size, storage_key, storage_mode,
          is_chunked, chunk_count, drive_file_id, drive_folder_id, drive_web_view_link, drive_download_link,
          created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 'drive', 0, 0, ?, ?, ?, ?, ?, ?)
      `
      ).run(
        fileId,
        workspaceId,
        folderId,
        name,
        mimeType,
        size,
        storageKey,
        driveFileId,
        driveFolderId,
        driveWebViewLink,
        driveDownloadLink,
        now,
        now
      );

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      res.status(201).json({
        file: {
          id: fileId,
          folderId,
          name,
          mimeType,
          size,
          storageMode: 'drive',
          isCloudBacked: true,
          isChunked: false,
          chunkCount: 0,
          hasLocalBinary: false,
          driveFileId,
          driveFolderId,
          driveWebViewLink,
          driveDownloadLink,
          createdAt: now,
          updatedAt: now,
        },
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 10c. Hydrate server disk cache from Firestore reassembled chunks for an existing file
  app.post(
    '/api/workspaces/:id/files/:fileId/hydrate',
    requireWorkspaceAuth,
    upload.single('file'),
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const fileId = String(req.params.fileId || '');

      const existing = db
        .prepare(
          'SELECT id, storage_key FROM files WHERE id = ? AND workspace_id = ?'
        )
        .get(fileId, workspaceId) as
        | { id: string; storage_key: string }
        | undefined;

      if (!existing || !req.file) {
        if (req.file) {
          try {
            fs.unlinkSync(req.file.path);
          } catch {
            // ignore
          }
        }
        res.status(404).json({ error: 'File record or binary missing.' });
        return;
      }

      try {
        const destPath = resolveSafeStoragePath(existing.storage_key);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.copyFileSync(req.file.path, destPath);
      } finally {
        try {
          fs.unlinkSync(req.file.path);
        } catch {
          // ignore
        }
      }

      res.json({ ok: true, hasLocalBinary: true });
    }
  );

  // 11. Rename / Move / Toggle Cloud vs Drive vs Local Storage Mode for File
  app.patch(
    '/api/workspaces/:id/files/:fileId',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const fileId = String(req.params.fileId || '');

      const existing = db
        .prepare(
          `SELECT id, name, folder_id, mime_type, size, storage_mode, is_chunked, chunk_count,
                  drive_file_id, drive_folder_id, drive_web_view_link, drive_download_link, created_at
           FROM files WHERE id = ? AND workspace_id = ?`
        )
        .get(fileId, workspaceId) as
        | {
            id: string;
            name: string;
            folder_id: string | null;
            mime_type: string;
            size: number;
            storage_mode?: string;
            is_chunked?: number;
            chunk_count?: number;
            drive_file_id?: string | null;
            drive_folder_id?: string | null;
            drive_web_view_link?: string | null;
            drive_download_link?: string | null;
            created_at: string;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      const nextName =
        req.body?.name !== undefined
          ? String(req.body.name).trim() || existing.name
          : existing.name;
      const nextFolderId =
        req.body?.folderId !== undefined
          ? req.body.folderId
            ? String(req.body.folderId)
            : null
          : existing.folder_id;

      let nextStorageMode: 'cloud' | 'drive' | 'local' =
        existing.storage_mode === 'local'
          ? 'local'
          : existing.storage_mode === 'drive'
            ? 'drive'
            : 'cloud';

      if (req.body?.storageMode !== undefined) {
        if (req.body.storageMode === 'local') nextStorageMode = 'local';
        else if (req.body.storageMode === 'drive') nextStorageMode = 'drive';
        else nextStorageMode = 'cloud';

        if (
          nextStorageMode === 'cloud' &&
          !isEligibleForCloudBackup(existing.size, 'cloud')
        ) {
          res.status(400).json({
            error:
              'File exceeds the 10 MB Cloud storage limit. Please use Google Drive or keep it as Local.',
          });
          return;
        }
      }

      const nextDriveFileId =
        req.body?.driveFileId !== undefined
          ? req.body.driveFileId
            ? String(req.body.driveFileId)
            : null
          : existing.drive_file_id || null;
      const nextDriveFolderId =
        req.body?.driveFolderId !== undefined
          ? req.body.driveFolderId
            ? String(req.body.driveFolderId)
            : null
          : existing.drive_folder_id || null;
      const nextDriveWebViewLink =
        req.body?.driveWebViewLink !== undefined
          ? req.body.driveWebViewLink
            ? String(req.body.driveWebViewLink)
            : null
          : existing.drive_web_view_link || null;
      const nextDriveDownloadLink =
        req.body?.driveDownloadLink !== undefined
          ? req.body.driveDownloadLink
            ? String(req.body.driveDownloadLink)
            : null
          : existing.drive_download_link || null;

      const nextIsChunked =
        nextStorageMode === 'cloud' && existing.size > CLOUD_INLINE_FILE_MAX_BYTES
          ? 1
          : 0;
      const nextChunkCount = nextIsChunked ? computeChunkCount(existing.size) : 0;

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE files
         SET name = ?, folder_id = ?, storage_mode = ?, is_chunked = ?, chunk_count = ?,
             drive_file_id = ?, drive_folder_id = ?, drive_web_view_link = ?, drive_download_link = ?,
             updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      ).run(
        nextName,
        nextFolderId,
        nextStorageMode,
        nextIsChunked,
        nextChunkCount,
        nextDriveFileId,
        nextDriveFolderId,
        nextDriveWebViewLink,
        nextDriveDownloadLink,
        now,
        fileId,
        workspaceId
      );

      db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
        now,
        workspaceId
      );

      const isCloudBacked = isEligibleForCloudBackup(
        existing.size,
        nextStorageMode
      );

      res.json({
        file: {
          id: fileId,
          folderId: nextFolderId,
          name: nextName,
          mimeType: existing.mime_type,
          size: existing.size,
          storageMode: nextStorageMode,
          isCloudBacked,
          isChunked: Boolean(nextIsChunked),
          chunkCount: nextChunkCount,
          driveFileId: nextDriveFileId,
          driveFolderId: nextDriveFolderId,
          driveWebViewLink: nextDriveWebViewLink,
          driveDownloadLink: nextDriveDownloadLink,
          createdAt: existing.created_at,
          updatedAt: now,
        },
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 12. Delete File
  app.delete(
    '/api/workspaces/:id/files/:fileId',
    requireWorkspaceAuth,
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const fileId = String(req.params.fileId || '');

      const existing = db
        .prepare(
          'SELECT id, storage_key, storage_mode FROM files WHERE id = ? AND workspace_id = ?'
        )
        .get(fileId, workspaceId) as
        | { id: string; storage_key: string; storage_mode?: string }
        | undefined;

      if (existing) {
        if (existing.storage_mode !== 'drive') {
          try {
            const fullPath = resolveSafeStoragePath(existing.storage_key);
            if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
          } catch {
            // ignore unlink errors
          }
        }
        db.prepare('DELETE FROM files WHERE id = ? AND workspace_id = ?').run(
          fileId,
          workspaceId
        );
        db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(
          new Date().toISOString(),
          workspaceId
        );
      }

      res.json({
        ok: true,
        cloudBackup: buildWorkspaceCloudBackup(workspaceId),
      });
    }
  );

  // 13. Stream File Content for Preview or Original Download
  app.get(
    '/api/workspaces/:id/files/:fileId/content',
    requireWorkspaceAuth,
    async (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const fileId = String(req.params.fileId || '');

      const fileRow = db
        .prepare(
          'SELECT id, name, mime_type, size, storage_key, storage_mode, is_chunked, chunk_count FROM files WHERE id = ? AND workspace_id = ?'
        )
        .get(fileId, workspaceId) as
        | {
            id: string;
            name: string;
            mime_type: string;
            size: number;
            storage_key: string;
            storage_mode?: string;
            is_chunked?: number;
            chunk_count?: number;
          }
        | undefined;

      if (!fileRow) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      try {
        const fullPath = resolveSafeStoragePath(fileRow.storage_key);
        const forceAttachment =
          String(req.query.download || '') === '1' ||
          isScriptableMarkupFile(fileRow.mime_type, fileRow.name);
        const safeDispositionName = fileRow.name.replace(/["\r\n]/g, '_');

        // Isolate streamed user uploads so uploaded HTML/SVG cannot execute scripts on this origin
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', 'sandbox');

        if (fs.existsSync(fullPath)) {
          const stat = fs.statSync(fullPath);
          res.setHeader(
            'Content-Type',
            fileRow.mime_type || 'application/octet-stream'
          );
          res.setHeader('Content-Length', String(stat.size));
          res.setHeader(
            'Content-Disposition',
            `${forceAttachment ? 'attachment' : 'inline'}; filename="${safeDispositionName}"`
          );
          fs.createReadStream(fullPath).pipe(res);
          return;
        }

        // Serverless fallback: fetch chunked cloud file directly from Firestore if <= 4 MB
        if (
          fileRow.is_chunked &&
          fileRow.chunk_count &&
          fileRow.size <= 4 * 1024 * 1024
        ) {
          const buf = await fetchCloudChunkedFileBuffer(
            workspaceId,
            fileRow.id,
            fileRow.chunk_count
          );
          if (buf) {
            try {
              fs.mkdirSync(path.dirname(fullPath), { recursive: true });
              fs.writeFileSync(fullPath, buf);
            } catch {
              // ignore /tmp write failure
            }
            res.setHeader(
              'Content-Type',
              fileRow.mime_type || 'application/octet-stream'
            );
            res.setHeader('Content-Length', String(buf.length));
            res.setHeader(
              'Content-Disposition',
              `${forceAttachment ? 'attachment' : 'inline'}; filename="${safeDispositionName}"`
            );
            res.send(buf);
            return;
          }
        }

        res.status(404).json({ error: 'File binary not found in storage.' });
      } catch {
        res.status(500).json({ error: 'Failed to read file from storage.' });
      }
    }
  );

  // 14. Export Folder or Entire Workspace as a .ZIP Archive
  app.get(
    '/api/workspaces/:id/export-zip',
    requireWorkspaceAuth,
    async (req: Request, res: Response) => {
      const workspaceId = String(req.params.id || '');
      const rootFolderId = req.query.folderId
        ? String(req.query.folderId)
        : null;

      const ws = db
        .prepare('SELECT id, name FROM workspaces WHERE id = ?')
        .get(workspaceId) as { id: string; name: string } | undefined;

      if (!ws) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      const allFolders = db
        .prepare('SELECT id, parent_id, name FROM folders WHERE workspace_id = ?')
        .all(workspaceId) as Array<{
        id: string;
        parent_id: string | null;
        name: string;
      }>;

      const allFiles = db
        .prepare(
          'SELECT id, folder_id, name, size, storage_key, storage_mode, is_chunked, chunk_count, drive_web_view_link FROM files WHERE workspace_id = ?'
        )
        .all(workspaceId) as Array<{
        id: string;
        folder_id: string | null;
        name: string;
        size: number;
        storage_key: string;
        storage_mode?: string;
        is_chunked?: number;
        chunk_count?: number;
        drive_web_view_link?: string | null;
      }>;

      const allNotes = db
        .prepare(
          'SELECT id, folder_id, title, content FROM notes WHERE workspace_id = ?'
        )
        .all(workspaceId) as Array<{
        id: string;
        folder_id: string | null;
        title: string;
        content: string;
      }>;

      const folderMap = new Map(allFolders.map((f) => [f.id, f]));

      const isDescendantOrSelf = (
        folderId: string | null,
        targetRootId: string | null
      ): boolean => {
        if (!targetRootId) return true;
        let curr = folderId;
        while (curr) {
          if (curr === targetRootId) return true;
          curr = folderMap.get(curr)?.parent_id || null;
        }
        return false;
      };

      const buildRelativePath = (folderId: string | null): string => {
        const segments: string[] = [];
        let curr = folderId;
        while (curr && curr !== rootFolderId) {
          const folder = folderMap.get(curr);
          if (!folder) break;
          segments.unshift(folder.name.replace(/[\\/]/g, '_'));
          curr = folder.parent_id;
        }
        return segments.join('/');
      };

      const archiveBaseName = rootFolderId
        ? (folderMap.get(rootFolderId)?.name || 'folder').replace(
            /[^a-zA-Z0-9_-]/g,
            '-'
          )
        : ws.name.replace(/[^a-zA-Z0-9_-]/g, '-');

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${archiveBaseName}-kitplan.zip"`
      );

      const archiverModule = archiver as unknown as {
        ZipArchive?: new (
          options?: archiver.ArchiverOptions
        ) => archiver.Archiver;
        default?: (
          format: string,
          options?: archiver.ArchiverOptions
        ) => archiver.Archiver;
      };

      const archive: archiver.Archiver | null = archiverModule.ZipArchive
        ? new archiverModule.ZipArchive({ zlib: { level: 9 } })
        : archiverModule.default
        ? archiverModule.default('zip', { zlib: { level: 9 } })
        : null;

      if (!archive) {
        res.status(500).json({ error: 'ZIP archiver unavailable.' });
        return;
      }

      archive.on('error', (err: Error) => {
        console.error('Archive error:', err);
        if (!res.headersSent) {
          res.status(500).end();
        }
      });
      archive.pipe(res);

      let entryCount = 0;

      for (const folderRow of allFolders) {
        if (folderRow.id === rootFolderId) continue;
        if (!isDescendantOrSelf(folderRow.id, rootFolderId)) continue;
        const relDir = buildRelativePath(folderRow.id);
        if (relDir) {
          archive.append('', { name: `${relDir}/` });
          entryCount++;
        }
      }

      let cumulativeZipBytes = 0;
      const maxServerlessZipBytes = IS_VERCEL ? 3.5 * 1024 * 1024 : 50 * 1024 * 1024;

      for (const fileRow of allFiles) {
        if (!isDescendantOrSelf(fileRow.folder_id, rootFolderId)) continue;
        if (fileRow.storage_mode === 'drive') {
          const relDir = buildRelativePath(fileRow.folder_id);
          const zipEntryPath = relDir
            ? `${relDir}/${fileRow.name}.drive-link.txt`
            : `${fileRow.name}.drive-link.txt`;
          archive.append(
            `Google Drive Shared File: ${fileRow.name}\nLink: ${fileRow.drive_web_view_link || fileRow.storage_key}\n`,
            { name: zipEntryPath }
          );
          entryCount++;
          continue;
        }
        try {
          const fullPath = resolveSafeStoragePath(fileRow.storage_key);
          const relDir = buildRelativePath(fileRow.folder_id);
          const zipEntryPath = relDir
            ? `${relDir}/${fileRow.name}`
            : fileRow.name;

          if (fs.existsSync(fullPath)) {
            if (cumulativeZipBytes + (fileRow.size || 0) <= maxServerlessZipBytes) {
              archive.file(fullPath, { name: zipEntryPath });
              cumulativeZipBytes += fileRow.size || 0;
              entryCount++;
            }
          } else if (
            fileRow.is_chunked &&
            fileRow.chunk_count &&
            cumulativeZipBytes + (fileRow.size || 0) <= maxServerlessZipBytes
          ) {
            const buf = await fetchCloudChunkedFileBuffer(
              workspaceId,
              fileRow.id,
              fileRow.chunk_count
            );
            if (buf) {
              archive.append(buf, { name: zipEntryPath });
              cumulativeZipBytes += buf.length;
              entryCount++;
            }
          }
        } catch {
          // skip unreadable file
        }
      }

      for (const noteRow of allNotes) {
        if (!isDescendantOrSelf(noteRow.folder_id, rootFolderId)) continue;
        const relDir = buildRelativePath(noteRow.folder_id);
        const safeNoteTitle = noteRow.title
          .replace(/[^a-zA-Z0-9 _.-]/g, '_')
          .trim();
        const fileName = safeNoteTitle.endsWith('.md')
          ? safeNoteTitle
          : `${safeNoteTitle || 'Note'}.md`;
        const zipEntryPath = relDir ? `${relDir}/${fileName}` : fileName;
        archive.append(noteRow.content || '', { name: zipEntryPath });
        entryCount++;
      }

      if (!rootFolderId) {
        const tasksRow = db
          .prepare(
            'SELECT tasks_json FROM workspace_tasks WHERE workspace_id = ?'
          )
          .get(workspaceId) as { tasks_json: string } | undefined;
        if (tasksRow?.tasks_json) {
          archive.append(tasksRow.tasks_json, {
            name: 'project-planner-tasks.json',
          });
          entryCount++;
        }
      }

      if (entryCount === 0) {
        const folderLabel = rootFolderId
          ? folderMap.get(rootFolderId)?.name || 'Folder'
          : ws.name;
        archive.append(
          `KitPlan Export: ${folderLabel}\nExported at ${new Date().toISOString()}\n(This folder currently contains no files or notes.)\n`,
          { name: 'README.txt' }
        );
      }

      archive.finalize();
    }
  );

  // Global sanitized JSON error handler (Multer limits, malformed JSON, unexpected errors)
  app.use(
    (
      err: unknown,
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (res.headersSent) return;
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: IS_VERCEL
              ? 'File exceeds the Vercel serverless upload limit. Use Google Drive or Cloud Chunked storage for larger files.'
              : 'File exceeds the 50 MB upload size limit.',
          });
          return;
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
          res.status(400).json({
            error: 'Too many files uploaded at once (maximum 30 per batch).',
          });
          return;
        }
        res.status(400).json({ error: 'File upload failed. Please try again.' });
        return;
      }

      if (
        err instanceof SyntaxError &&
        'status' in err &&
        (err as { status?: number }).status === 400
      ) {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }

      console.error('Unhandled API error:', err);
      res.status(500).json({ error: 'Internal server error.' });
    }
  );

  return app;
}
