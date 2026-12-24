export const STORAGE_KEY = 'kitplan_hospital_pharmacy_planner_v1';
export const THEME_KEY = 'kitplan_theme_mode_v1';

export type WorkspaceColorKey =
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'purple'
  | 'rose'
  | 'sky'
  | 'teal'
  | 'orange';

export const WORKSPACE_COLOR_KEYS: WorkspaceColorKey[] = [
  'indigo',
  'emerald',
  'amber',
  'purple',
  'rose',
  'sky',
  'teal',
  'orange',
];

export interface ColorPalette {
  key: WorkspaceColorKey;
  label: string;
  swatchClass: string;
  dotClass: string;
  barClass: string;
  gradientBarClass: string;
  textClass: string;
  badgeClass: string;
  softBgClass: string;
  borderHoverClass: string;
  ringClass: string;
  avatarClass: string;
  activeFilterClass: string;
  primaryBtnClass: string;
  headerIconClass: string;
}

export const COLOR_PALETTES: Record<WorkspaceColorKey, ColorPalette> = {
  indigo: {
    key: 'indigo',
    label: 'Indigo',
    swatchClass: 'bg-indigo-500',
    dotClass: 'bg-indigo-500',
    barClass: 'bg-indigo-500',
    gradientBarClass: 'from-indigo-500 to-violet-500',
    textClass: 'text-indigo-600 dark:text-indigo-400',
    badgeClass:
      'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30',
    softBgClass: 'bg-indigo-50/70 dark:bg-indigo-500/10',
    borderHoverClass: 'hover:border-indigo-500/60',
    ringClass: 'ring-indigo-500/20 border-indigo-500/40',
    avatarClass:
      'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
    activeFilterClass:
      'bg-indigo-600 text-white border-indigo-500 shadow-sm shadow-indigo-500/20',
    primaryBtnClass: 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/20',
    headerIconClass: 'from-indigo-500 to-violet-600 shadow-indigo-500/20',
  },
  emerald: {
    key: 'emerald',
    label: 'Emerald',
    swatchClass: 'bg-emerald-500',
    dotClass: 'bg-emerald-500',
    barClass: 'bg-emerald-500',
    gradientBarClass: 'from-emerald-500 to-teal-500',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
    softBgClass: 'bg-emerald-50/70 dark:bg-emerald-500/10',
    borderHoverClass: 'hover:border-emerald-500/60',
    ringClass: 'ring-emerald-500/20 border-emerald-500/40',
    avatarClass:
      'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    activeFilterClass:
      'bg-emerald-600 text-white border-emerald-500 shadow-sm shadow-emerald-500/20',
    primaryBtnClass: 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/20',
    headerIconClass: 'from-emerald-500 to-teal-600 shadow-emerald-500/20',
  },
  amber: {
    key: 'amber',
    label: 'Amber',
    swatchClass: 'bg-amber-500',
    dotClass: 'bg-amber-500',
    barClass: 'bg-amber-500',
    gradientBarClass: 'from-amber-500 to-orange-500',
    textClass: 'text-amber-600 dark:text-amber-400',
    badgeClass:
      'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
    softBgClass: 'bg-amber-50/70 dark:bg-amber-500/10',
    borderHoverClass: 'hover:border-amber-500/60',
    ringClass: 'ring-amber-500/20 border-amber-500/40',
    avatarClass:
      'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    activeFilterClass:
      'bg-amber-600 text-white border-amber-500 shadow-sm shadow-amber-500/20',
    primaryBtnClass: 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/20',
    headerIconClass: 'from-amber-500 to-orange-600 shadow-amber-500/20',
  },
  purple: {
    key: 'purple',
    label: 'Purple',
    swatchClass: 'bg-purple-500',
    dotClass: 'bg-purple-500',
    barClass: 'bg-purple-500',
    gradientBarClass: 'from-purple-500 to-fuchsia-500',
    textClass: 'text-purple-600 dark:text-purple-400',
    badgeClass:
      'bg-purple-50 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/30',
    softBgClass: 'bg-purple-50/70 dark:bg-purple-500/10',
    borderHoverClass: 'hover:border-purple-500/60',
    ringClass: 'ring-purple-500/20 border-purple-500/40',
    avatarClass:
      'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30',
    activeFilterClass:
      'bg-purple-600 text-white border-purple-500 shadow-sm shadow-purple-500/20',
    primaryBtnClass: 'bg-purple-600 hover:bg-purple-500 text-white shadow-purple-600/20',
    headerIconClass: 'from-purple-500 to-fuchsia-600 shadow-purple-500/20',
  },
  rose: {
    key: 'rose',
    label: 'Rose',
    swatchClass: 'bg-rose-500',
    dotClass: 'bg-rose-500',
    barClass: 'bg-rose-500',
    gradientBarClass: 'from-rose-500 to-pink-500',
    textClass: 'text-rose-600 dark:text-rose-400',
    badgeClass:
      'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
    softBgClass: 'bg-rose-50/70 dark:bg-rose-500/10',
    borderHoverClass: 'hover:border-rose-500/60',
    ringClass: 'ring-rose-500/20 border-rose-500/40',
    avatarClass:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    activeFilterClass:
      'bg-rose-600 text-white border-rose-500 shadow-sm shadow-rose-500/20',
    primaryBtnClass: 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/20',
    headerIconClass: 'from-rose-500 to-pink-600 shadow-rose-500/20',
  },
  sky: {
    key: 'sky',
    label: 'Sky',
    swatchClass: 'bg-sky-500',
    dotClass: 'bg-sky-500',
    barClass: 'bg-sky-500',
    gradientBarClass: 'from-sky-500 to-blue-500',
    textClass: 'text-sky-600 dark:text-sky-400',
    badgeClass:
      'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
    softBgClass: 'bg-sky-50/70 dark:bg-sky-500/10',
    borderHoverClass: 'hover:border-sky-500/60',
    ringClass: 'ring-sky-500/20 border-sky-500/40',
    avatarClass:
      'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    activeFilterClass:
      'bg-sky-600 text-white border-sky-500 shadow-sm shadow-sky-500/20',
    primaryBtnClass: 'bg-sky-600 hover:bg-sky-500 text-white shadow-sky-600/20',
    headerIconClass: 'from-sky-500 to-blue-600 shadow-sky-500/20',
  },
  teal: {
    key: 'teal',
    label: 'Teal',
    swatchClass: 'bg-teal-500',
    dotClass: 'bg-teal-500',
    barClass: 'bg-teal-500',
    gradientBarClass: 'from-teal-500 to-cyan-500',
    textClass: 'text-teal-600 dark:text-teal-400',
    badgeClass:
      'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30',
    softBgClass: 'bg-teal-50/70 dark:bg-teal-500/10',
    borderHoverClass: 'hover:border-teal-500/60',
    ringClass: 'ring-teal-500/20 border-teal-500/40',
    avatarClass:
      'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/30',
    activeFilterClass:
      'bg-teal-600 text-white border-teal-500 shadow-sm shadow-teal-500/20',
    primaryBtnClass: 'bg-teal-600 hover:bg-teal-500 text-white shadow-teal-600/20',
    headerIconClass: 'from-teal-500 to-cyan-600 shadow-teal-500/20',
  },
  orange: {
    key: 'orange',
    label: 'Orange',
    swatchClass: 'bg-orange-500',
    dotClass: 'bg-orange-500',
    barClass: 'bg-orange-500',
    gradientBarClass: 'from-orange-500 to-red-500',
    textClass: 'text-orange-600 dark:text-orange-400',
    badgeClass:
      'bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-500/30',
    softBgClass: 'bg-orange-50/70 dark:bg-orange-500/10',
    borderHoverClass: 'hover:border-orange-500/60',
    ringClass: 'ring-orange-500/20 border-orange-500/40',
    avatarClass:
      'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
    activeFilterClass:
      'bg-orange-600 text-white border-orange-500 shadow-sm shadow-orange-500/20',
    primaryBtnClass: 'bg-orange-600 hover:bg-orange-500 text-white shadow-orange-600/20',
    headerIconClass: 'from-orange-500 to-red-600 shadow-orange-500/20',
  },
};

export function getColorPalette(color?: string): ColorPalette {
  if (color && color in COLOR_PALETTES) {
    return COLOR_PALETTES[color as WorkspaceColorKey];
  }
  return COLOR_PALETTES.indigo;
}

export function getMemberInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '??';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export type MemberName = string;
export type PhaseName = string;

export type TaskStatus = 'To Do' | 'In Progress' | 'Review' | 'Done';

export const STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Review', 'Done'];

export const STATUS_STYLES: Record<
  TaskStatus,
  {
    badgeClass: string;
    textClass: string;
    selectClass: string;
    dotClass: string;
  }
> = {
  'To Do': {
    badgeClass:
      'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    textClass: 'text-slate-600 dark:text-slate-400',
    selectClass:
      'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700',
    dotClass: 'bg-slate-400',
  },
  'In Progress': {
    badgeClass:
      'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
    textClass: 'text-sky-600 dark:text-sky-400',
    selectClass:
      'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-500/40',
    dotClass: 'bg-sky-500',
  },
  Review: {
    badgeClass:
      'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
    textClass: 'text-amber-600 dark:text-amber-400',
    selectClass:
      'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-500/40',
    dotClass: 'bg-amber-500',
  },
  Done: {
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    selectClass:
      'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40',
    dotClass: 'bg-emerald-500',
  },
};

export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export const PRIORITIES: TaskPriority[] = ['Low', 'Medium', 'High', 'Urgent'];

export const PRIORITY_STYLES: Record<
  TaskPriority,
  {
    badgeClass: string;
    dotClass: string;
  }
> = {
  Low: {
    badgeClass:
      'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700',
    dotClass: 'bg-slate-400',
  },
  Medium: {
    badgeClass:
      'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
    dotClass: 'bg-sky-500',
  },
  High: {
    badgeClass:
      'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
    dotClass: 'bg-amber-500',
  },
  Urgent: {
    badgeClass:
      'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
    dotClass: 'bg-rose-500',
  },
};

export interface DueDateAlert {
  level: 'overdue' | 'due-today' | 'due-soon';
  label: string;
  badgeClass: string;
}

export function getDueDateAlert(dueDate?: string, status?: TaskStatus): DueDateAlert | null {
  if (!dueDate || status === 'Done') return null;
  const parts = dueDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      level: 'overdue',
      label: `Overdue (${Math.abs(diffDays)}d)`,
      badgeClass:
        'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30 font-semibold',
    };
  }
  if (diffDays === 0) {
    return {
      level: 'due-today',
      label: 'Due Today',
      badgeClass:
        'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 font-semibold',
    };
  }
  if (diffDays <= 2) {
    return {
      level: 'due-soon',
      label: `Due in ${diffDays}d`,
      badgeClass:
        'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30 font-medium',
    };
  }
  return null;
}

export type ActiveView = 'checklist' | 'kanban' | 'roadmap';

export interface MemberMeta {
  name: string;
  initials: string;
  role: string;
  color: WorkspaceColorKey;
  textClass: string;
  dotClass: string;
  barClass: string;
  ringClass: string;
  avatarClass: string;
  activeFilterClass: string;
}

export const MEMBERS: Record<string, MemberMeta> = {
  BUN: {
    name: 'BUN',
    initials: 'BU',
    role: 'Project Planning & ER Design (Steps 1–3)',
    color: 'indigo',
    ...COLOR_PALETTES.indigo,
  },
  Rith: {
    name: 'Rith',
    initials: 'RI',
    role: 'Relational Schema & Normalization (Step 4)',
    color: 'emerald',
    ...COLOR_PALETTES.emerald,
  },
  Hout: {
    name: 'Hout',
    initials: 'HO',
    role: 'SQL DDL & Sample Data Creation (Steps 5–6)',
    color: 'amber',
    ...COLOR_PALETTES.amber,
  },
  Kun: {
    name: 'Kun',
    initials: 'KU',
    role: 'SQL Queries, Views & Final Report (Steps 7–9)',
    color: 'purple',
    ...COLOR_PALETTES.purple,
  },
};

export const PHASES: string[] = [
  'Phase 1 - Conceptual & Logical Design',
  'Phase 2 - Physical SQL Implementation',
  'Phase 3 - Documentation & Presentation',
];

export const DEFAULT_CUSTOM_PHASES: string[] = [
  'Phase 1 - Planning',
  'Phase 2 - Implementation',
  'Phase 3 - Review & Delivery',
];

export interface SubTask {
  id: string;
  text: string;
  done: boolean;
  isCustom?: boolean;
}

export interface ProjectTask {
  id: number;
  title: string;
  assignees: string[];
  phase: string;
  dependsOn: number[];
  status: TaskStatus;
  priority?: TaskPriority;
  dueDate: string;
  notes: string;
  isCustom?: boolean;
  subtasks: SubTask[];
}

export const ROADMAP_STAGES: Array<{
  label: string;
  ownerLabel: string;
  taskIds: number[];
}> = [
  {
    label: 'STAGE 1: PLANNING & ER',
    ownerLabel: 'BUN (Tasks 1–3)',
    taskIds: [1, 2, 3],
  },
  {
    label: 'STAGE 2: RELATIONAL MODEL',
    ownerLabel: 'Rith (Task 4)',
    taskIds: [4],
  },
  {
    label: 'STAGE 3: SQL DDL & SEEDING',
    ownerLabel: 'Hout (Tasks 5–6)',
    taskIds: [5, 6],
  },
  {
    label: 'STAGE 4: QUERIES & REPORT',
    ownerLabel: 'Kun & All (Tasks 7–9)',
    taskIds: [7, 8, 9],
  },
];

export function getDefaultTasks(): ProjectTask[] {
  return [
    {
      id: 1,
      title: 'Step 1: Define System Scope, Business Rules & Core Entities',
      assignees: ['BUN'],
      phase: 'Phase 1 - Conceptual & Logical Design',
      dependsOn: [],
      status: 'To Do',
      priority: 'High',
      dueDate: '2025-05-10',
      notes: '',
      subtasks: [
        {
          id: '1-1',
          text: 'Document hospital & pharmacy operational workflows (patient admission, prescriptions, dispensing)',
          done: false,
        },
        {
          id: '1-2',
          text: 'Finalize core entities: Patient, Doctor, Department, Appointment, Prescription, Medication, Supplier, Invoice',
          done: false,
        },
        {
          id: '1-3',
          text: 'Write clear business rules governing cardinality and participation constraints',
          done: false,
        },
      ],
    },
    {
      id: 2,
      title: 'Step 2: Identify Attributes, Keys, Domains & Composite/Multi-valued Fields',
      assignees: ['BUN'],
      phase: 'Phase 1 - Conceptual & Logical Design',
      dependsOn: [1],
      status: 'To Do',
      priority: 'High',
      dueDate: '2025-05-12',
      notes: '',
      subtasks: [
        {
          id: '2-1',
          text: 'Define primary keys (PK), candidate keys, and required vs. optional attributes for each entity',
          done: false,
        },
        {
          id: '2-2',
          text: 'Identify composite attributes (e.g., FullName, Address) and derived attributes (e.g., Age, TotalCost)',
          done: false,
        },
        {
          id: '2-3',
          text: 'Establish domain constraints (data types, value ranges, status enums)',
          done: false,
        },
      ],
    },
    {
      id: 3,
      title: 'Step 3: Construct Complete Entity-Relationship (ER / EER) Diagram',
      assignees: ['BUN'],
      phase: 'Phase 1 - Conceptual & Logical Design',
      dependsOn: [1, 2],
      status: 'To Do',
      priority: 'High',
      dueDate: '2025-05-15',
      notes: '',
      subtasks: [
        {
          id: '3-1',
          text: 'Draw complete ER diagram using Chen or Crow’s Foot notation',
          done: false,
        },
        {
          id: '3-2',
          text: 'Resolve M:N relationships (e.g., Prescription ↔ Medication via Prescription_Item associative entity)',
          done: false,
        },
        {
          id: '3-3',
          text: 'Review ER diagram with Rith before relational mapping handoff',
          done: false,
        },
      ],
    },
    {
      id: 4,
      title: 'Step 4: Map ER Model to Relational Schema & Normalize to 3NF / BCNF',
      assignees: ['Rith'],
      phase: 'Phase 1 - Conceptual & Logical Design',
      dependsOn: [3],
      status: 'To Do',
      priority: 'High',
      dueDate: '2025-05-18',
      notes: '',
      subtasks: [
        {
          id: '4-1',
          text: 'Convert all strong/weak entities and relationships into relational tables with FK references',
          done: false,
        },
        {
          id: '4-2',
          text: 'Verify 1NF, 2NF, and 3NF (eliminate partial and transitive functional dependencies)',
          done: false,
        },
        {
          id: '4-3',
          text: 'Produce relational schema diagram and data dictionary for Hout’s SQL DDL phase',
          done: false,
        },
      ],
    },
    {
      id: 5,
      title: 'Step 5: Write SQL DDL Scripts (Tables, PK/FK, Check & Unique Constraints)',
      assignees: ['Hout'],
      phase: 'Phase 2 - Physical SQL Implementation',
      dependsOn: [4],
      status: 'To Do',
      priority: 'High',
      dueDate: '2025-05-21',
      notes: '',
      subtasks: [
        {
          id: '5-1',
          text: 'Write CREATE TABLE statements in proper dependency order with ON DELETE / ON UPDATE actions',
          done: false,
        },
        {
          id: '5-2',
          text: 'Add CHECK constraints (e.g., positive stock quantity, valid dates, dosage > 0)',
          done: false,
        },
        {
          id: '5-3',
          text: 'Create performance indexes on frequently queried foreign keys and search columns',
          done: false,
        },
      ],
    },
    {
      id: 6,
      title: 'Step 6: Populate Database with Realistic Hospital & Pharmacy Seed Data (DML)',
      assignees: ['Hout'],
      phase: 'Phase 2 - Physical SQL Implementation',
      dependsOn: [5],
      status: 'To Do',
      priority: 'Medium',
      dueDate: '2025-05-24',
      notes: '',
      subtasks: [
        {
          id: '6-1',
          text: 'Insert sample records for Departments, Doctors, Patients, and Suppliers',
          done: false,
        },
        {
          id: '6-2',
          text: 'Insert Medications with varied stock levels, expiration dates, and unit prices',
          done: false,
        },
        {
          id: '6-3',
          text: 'Insert Appointments, Prescriptions, Prescription_Items, and Billing Invoices',
          done: false,
        },
      ],
    },
    {
      id: 7,
      title: 'Step 7: Develop Complex Analytical SQL Queries, Views, Triggers & Procedures',
      assignees: ['Kun'],
      phase: 'Phase 2 - Physical SQL Implementation',
      dependsOn: [6],
      status: 'To Do',
      priority: 'High',
      dueDate: '2025-05-27',
      notes: '',
      subtasks: [
        {
          id: '7-1',
          text: 'Write multi-table JOIN, GROUP BY, HAVING, and subquery reports (e.g., revenue by department, low-stock alerts)',
          done: false,
        },
        {
          id: '7-2',
          text: 'Create SQL Views for Patient Medical Summary and Pharmacy Inventory Status',
          done: false,
        },
        {
          id: '7-3',
          text: 'Test and capture output screenshots of all queries executing cleanly',
          done: false,
        },
      ],
    },
    {
      id: 8,
      title: 'Step 8: Compile Comprehensive Final Project Documentation Report',
      assignees: ['Kun', 'BUN', 'Rith', 'Hout'],
      phase: 'Phase 3 - Documentation & Presentation',
      dependsOn: [3, 4, 5, 7],
      status: 'To Do',
      priority: 'Medium',
      dueDate: '2025-05-29',
      notes: '',
      subtasks: [
        {
          id: '8-1',
          text: 'Assemble introduction, business rules, ER diagram, and relational schema sections',
          done: false,
        },
        {
          id: '8-2',
          text: 'Include formatted SQL DDL, DML, and complex query results with explanations',
          done: false,
        },
        {
          id: '8-3',
          text: 'Proofread formatting, table of contents, and team member contribution matrix',
          done: false,
        },
      ],
    },
    {
      id: 9,
      title: 'Step 9: Prepare Slide Deck & Rehearse Live SQL Demo Presentation',
      assignees: ['BUN', 'Rith', 'Hout', 'Kun'],
      phase: 'Phase 3 - Documentation & Presentation',
      dependsOn: [8],
      status: 'To Do',
      priority: 'Medium',
      dueDate: '2025-05-31',
      notes: '',
      subtasks: [
        {
          id: '9-1',
          text: 'Design presentation slides covering architecture, ER/schema design, and key SQL highlights',
          done: false,
        },
        {
          id: '9-2',
          text: 'Prepare live database environment for Q&A demonstration',
          done: false,
        },
        {
          id: '9-3',
          text: 'Conduct full team timing rehearsal (each member presents their respective steps)',
          done: false,
        },
      ],
    },
  ];
}

export function getTaskProgress(task: ProjectTask): number {
  if (task.status === 'Done') return 1;
  if (!task.subtasks || task.subtasks.length === 0) {
    if (task.status === 'Review') return 0.75;
    if (task.status === 'In Progress') return 0.5;
    return 0;
  }
  const completed = task.subtasks.filter((s) => s.done).length;
  return completed / task.subtasks.length;
}

export function formatDependencies(dependsOn: number[]): string {
  if (!dependsOn || dependsOn.length === 0) return 'None (Start immediately)';
  return dependsOn.map((id) => `Task #${id}`).join(', ');
}
