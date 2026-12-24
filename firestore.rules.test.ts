/**
 * Phase 0: Security Rules Verification Spec for Dirty Dozen Payloads
 * Verifies that adversarial payloads against /kitplan_workspaces/{workspaceId}
 * and /kitplan_workspaces/{workspaceId}/file_chunks/{chunkId}
 * are rejected with PERMISSION_DENIED by firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'create' | 'update';
  payload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

const baseValidPayload = {
  id: 'ws-hospital-pharmacy',
  name: 'Hospital & Pharmacy Management System',
  description: 'MySQL Relational Database Engineering',
  color: 'indigo',
  passwordHash: '',
  isDefault: true,
  tasks: [],
  members: [],
  folders: [],
  notes: [],
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

const baseValidChunkPayload = {
  id: 'file-1_c0',
  workspaceId: 'ws-hospital-pharmacy',
  fileId: 'file-1',
  chunkIndex: 0,
  totalChunks: 1,
  dataBase64: 'SGVsbG8=',
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Shadow Field Injection',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'create',
    payload: { ...baseValidPayload, isAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'ID Mismatch / Spoofing',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'create',
    payload: { ...baseValidPayload, id: 'ws-other' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Oversized Document ID (>128 chars)',
    path: `/kitplan_workspaces/${'a'.repeat(135)}`,
    operation: 'create',
    payload: { ...baseValidPayload, id: 'a'.repeat(135) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Invalid Characters in ID',
    path: '/kitplan_workspaces/invalid$id!',
    operation: 'create',
    payload: { ...baseValidPayload, id: 'invalid$id!' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Missing Required Field (tasks)',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'create',
    payload: {
      id: 'ws-hospital-pharmacy',
      name: 'Hospital',
      description: '',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Oversized Workspace Name (>200 chars)',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'create',
    payload: { ...baseValidPayload, name: 'N'.repeat(250) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Oversized Description (>2000 chars)',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'create',
    payload: { ...baseValidPayload, description: 'D'.repeat(2500) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Unbounded Tasks Array (>100 items)',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'create',
    payload: { ...baseValidPayload, tasks: new Array(105).fill({}) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Type Confusion on Tasks (string instead of list)',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'create',
    payload: { ...baseValidPayload, tasks: 'not-a-list' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immortal Field Mutation (createdAt)',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'update',
    payload: { ...baseValidPayload, createdAt: '2099-01-01T00:00:00.000Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Immortal Field Mutation (isDefault)',
    path: '/kitplan_workspaces/ws-hospital-pharmacy',
    operation: 'update',
    payload: { ...baseValidPayload, isDefault: false },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Oversized File Chunk Count (>22 chunks / >10 MB)',
    path: '/kitplan_workspaces/ws-hospital-pharmacy/file_chunks/file-1_c0',
    operation: 'create',
    payload: { ...baseValidChunkPayload, totalChunks: 40 },
    expectedResult: 'PERMISSION_DENIED',
  },
];
