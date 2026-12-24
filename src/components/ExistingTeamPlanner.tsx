import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveView,
  COLOR_PALETTES,
  DEFAULT_CUSTOM_PHASES,
  formatDependencies,
  getColorPalette,
  getDefaultTasks,
  getDueDateAlert,
  getMemberInitials,
  getTaskProgress,
  MemberMeta,
  MemberName,
  MEMBERS,
  PhaseName,
  PHASES,
  PRIORITIES,
  PRIORITY_STYLES,
  ProjectTask,
  ROADMAP_STAGES,
  STATUS_STYLES,
  STATUSES,
  TaskPriority,
  TaskStatus,
  WORKSPACE_COLOR_KEYS,
  WorkspaceColorKey,
} from '../data/plannerData';
import { WorkspaceMember } from '../types/kitplan';
import { triggerBlobDownload } from '../utils/download';

interface ExistingTeamPlannerProps {
  workspaceId?: string;
  workspaceName: string;
  workspaceDescription: string;
  workspaceColor?: string;
  isDefaultWorkspace: boolean;
  tasks: ProjectTask[];
  onTasksChange: (nextTasks: ProjectTask[]) => void;
  workspaceMembers: WorkspaceMember[];
  onUpdateWorkspaceMember?: (
    memberId: string,
    updates: { name?: string; role?: string; color?: string }
  ) => Promise<void>;
  customPhases?: string[];
  onCustomPhasesChange?: (nextPhases: string[]) => void;
  onOpenWorkspaceSettings?: () => void;
  isDark: boolean;
  onToggleDark: () => void;
  onShowToast: (msg: string) => void;
}

export const PHASES_STORAGE_PREFIX = 'kitplan_workspace_phases_v1_';

export default function ExistingTeamPlanner({
  workspaceId = 'default',
  workspaceName,
  workspaceDescription,
  workspaceColor = 'indigo',
  isDefaultWorkspace,
  tasks,
  onTasksChange,
  workspaceMembers,
  onUpdateWorkspaceMember,
  customPhases,
  onCustomPhasesChange,
  onOpenWorkspaceSettings,
  isDark,
  onToggleDark,
  onShowToast,
}: ExistingTeamPlannerProps) {
  const wsPalette = getColorPalette(workspaceColor);

  const [activeView, setActiveView] = useState<ActiveView>('checklist');
  const [filterMember, setFilterMember] = useState<string>('All');
  const [filterStatus, setFilterStatus] = useState<'All' | TaskStatus>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Dynamic workspace members list with custom colors (also tolerates member_name if returned from raw rows)
  const activeMembers = useMemo<MemberMeta[]>(() => {
    if (workspaceMembers && workspaceMembers.length > 0) {
      return workspaceMembers
        .map((wm, idx) => {
          const rawObj = wm as WorkspaceMember & { member_name?: string };
          const memberName = (rawObj.name || rawObj.member_name || '').trim();
          if (!memberName) return null;
          const fallbackColor =
            MEMBERS[memberName]?.color ||
            WORKSPACE_COLOR_KEYS[idx % WORKSPACE_COLOR_KEYS.length];
          const colorKey = (wm.color as WorkspaceColorKey) || fallbackColor;
          const pal = getColorPalette(colorKey);
          return {
            name: memberName,
            initials: getMemberInitials(memberName),
            role:
              wm.role ||
              (isDefaultWorkspace && MEMBERS[memberName]
                ? MEMBERS[memberName].role
                : 'Contributor'),
            color: pal.key,
            textClass: pal.textClass,
            dotClass: pal.dotClass,
            barClass: pal.barClass,
            ringClass: pal.ringClass,
            avatarClass: pal.avatarClass,
            activeFilterClass: pal.activeFilterClass,
          };
        })
        .filter((item): item is MemberMeta => item !== null);
    }
    if (isDefaultWorkspace) {
      return Object.values(MEMBERS);
    }
    const defaultPal = getColorPalette(workspaceColor);
    return [
      {
        name: 'Owner',
        initials: 'OW',
        role: 'Workspace Owner',
        color: defaultPal.key,
        textClass: defaultPal.textClass,
        dotClass: defaultPal.dotClass,
        barClass: defaultPal.barClass,
        ringClass: defaultPal.ringClass,
        avatarClass: defaultPal.avatarClass,
        activeFilterClass: defaultPal.activeFilterClass,
      },
    ];
  }, [workspaceMembers, isDefaultWorkspace, workspaceColor]);

  const activeMemberNames = useMemo(
    () => activeMembers.map((m) => m.name),
    [activeMembers]
  );

  const memberMetaMap = useMemo<Record<string, MemberMeta>>(() => {
    const map: Record<string, MemberMeta> = {};
    activeMembers.forEach((m) => {
      map[m.name] = m;
    });
    return map;
  }, [activeMembers]);

  const getMemberMeta = (name: string): MemberMeta => {
    if (memberMetaMap[name]) return memberMetaMap[name];
    if (isDefaultWorkspace && MEMBERS[name]) return MEMBERS[name];
    const pal = getColorPalette(workspaceColor);
    return {
      name,
      initials: getMemberInitials(name),
      role: 'Member',
      color: pal.key,
      textClass: pal.textClass,
      dotClass: pal.dotClass,
      barClass: pal.barClass,
      ringClass: pal.ringClass,
      avatarClass: pal.avatarClass,
      activeFilterClass: pal.activeFilterClass,
    };
  };

  // Automatically reset filterMember if that member was deleted from the workspace
  useEffect(() => {
    if (filterMember !== 'All' && !activeMemberNames.includes(filterMember)) {
      setFilterMember('All');
    }
  }, [activeMemberNames, filterMember]);

  // Customizable per-workspace phases state (stored in localStorage + inferred from existing tasks)
  const [savedCustomPhases, setSavedCustomPhases] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(
        `${PHASES_STORAGE_PREFIX}${workspaceId}`
      );
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter(
            (p): p is string => typeof p === 'string' && p.trim().length > 0
          );
        }
      }
    } catch {
      // ignore storage errors
    }
    return isDefaultWorkspace ? [...PHASES] : [...DEFAULT_CUSTOM_PHASES];
  });

  // Reload saved custom phases when switching workspaces
  useEffect(() => {
    try {
      const raw = localStorage.getItem(
        `${PHASES_STORAGE_PREFIX}${workspaceId}`
      );
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSavedCustomPhases(
            parsed.filter(
              (p): p is string => typeof p === 'string' && p.trim().length > 0
            )
          );
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    setSavedCustomPhases(
      isDefaultWorkspace ? [...PHASES] : [...DEFAULT_CUSTOM_PHASES]
    );
  }, [workspaceId, isDefaultWorkspace]);

  const activeSavedPhases = useMemo(
    () =>
      customPhases && customPhases.length > 0
        ? customPhases
        : savedCustomPhases,
    [customPhases, savedCustomPhases]
  );

  const workspacePhases = useMemo<string[]>(() => {
    const set = new Set<string>();
    activeSavedPhases.forEach((p) => {
      if (p.trim()) set.add(p.trim());
    });
    tasks.forEach((t) => {
      if (t.phase && t.phase.trim()) {
        set.add(t.phase.trim());
      }
    });
    if (set.size === 0) {
      const fallbacks = isDefaultWorkspace ? PHASES : DEFAULT_CUSTOM_PHASES;
      fallbacks.forEach((p) => set.add(p));
    }
    return Array.from(set);
  }, [activeSavedPhases, tasks, isDefaultWorkspace]);

  const registerPhaseForWorkspace = (phaseName: string) => {
    const clean = phaseName.trim();
    if (!clean) return;
    if (activeSavedPhases.includes(clean)) return;
    const next = [...activeSavedPhases, clean];
    setSavedCustomPhases(next);
    if (onCustomPhasesChange) {
      onCustomPhasesChange(next);
    }
    try {
      localStorage.setItem(
        `${PHASES_STORAGE_PREFIX}${workspaceId}`,
        JSON.stringify(next)
      );
    } catch {
      // ignore storage errors
    }
  };

  // Task Details / Edit Modal state
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
  const [modalTitle, setModalTitle] = useState<string>('');
  const [modalStatus, setModalStatus] = useState<TaskStatus>('To Do');
  const [modalPriority, setModalPriority] = useState<TaskPriority>('Medium');
  const [modalDueDate, setModalDueDate] = useState<string>('');
  const [modalPhase, setModalPhase] = useState<PhaseName>('');
  const [isModalCustomPhaseMode, setIsModalCustomPhaseMode] =
    useState<boolean>(false);
  const [modalCustomPhaseInput, setModalCustomPhaseInput] =
    useState<string>('');
  const [modalAssignees, setModalAssignees] = useState<MemberName[]>([]);
  const [modalDependsOn, setModalDependsOn] = useState<number[]>([]);
  const [modalNotes, setModalNotes] = useState<string>('');
  const [newSubtaskInput, setNewSubtaskInput] = useState<string>('');

  // Add Custom Task Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [newTaskTitle, setNewTaskTitle] = useState<string>('');
  const [newTaskPhase, setNewTaskPhase] = useState<PhaseName>('');
  const [isNewTaskCustomPhaseMode, setIsNewTaskCustomPhaseMode] =
    useState<boolean>(false);
  const [newTaskCustomPhaseInput, setNewTaskCustomPhaseInput] =
    useState<string>('');
  const [newTaskPriority, setNewTaskPriority] =
    useState<TaskPriority>('Medium');
  const [newTaskDueDate, setNewTaskDueDate] = useState<string>('');
  const [newTaskAssignees, setNewTaskAssignees] = useState<MemberName[]>([]);
  const [newTaskDependsOn, setNewTaskDependsOn] = useState<number[]>([]);
  const [newTaskFirstSubtask, setNewTaskFirstSubtask] = useState<string>('');

  // Keep newTaskAssignees synced with activeMemberNames when workspace members change
  useEffect(() => {
    setNewTaskAssignees((prev) => {
      const valid = prev.filter((a) => activeMemberNames.includes(a));
      if (valid.length > 0) return valid;
      return activeMemberNames[0] ? [activeMemberNames[0]] : ['Owner'];
    });
  }, [activeMemberNames]);

  const handleOpenAddModal = () => {
    const defaultAssignee = activeMemberNames[0] || 'Owner';
    setNewTaskAssignees((prev) => {
      const valid = prev.filter((a) => activeMemberNames.includes(a));
      return valid.length > 0 ? valid : [defaultAssignee];
    });
    const defaultPhase =
      workspacePhases[0] ||
      (isDefaultWorkspace
        ? 'Phase 1 - Planning & Design'
        : 'Phase 1 - Planning');
    setNewTaskPhase((prev) =>
      prev && workspacePhases.includes(prev) ? prev : defaultPhase
    );
    setNewTaskPriority('Medium');
    setNewTaskDependsOn([]);
    setIsNewTaskCustomPhaseMode(false);
    setNewTaskCustomPhaseInput('');
    setIsAddModalOpen(true);
  };

  // Confirmation Modal state
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  // Drag & Drop state for Kanban
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Computed overall project statistics
  const overallStats = useMemo(() => {
    const totalTasks = tasks.length;
    const doneTasks = tasks.filter((t) => t.status === 'Done').length;
    let totalSub = 0;
    let doneSub = 0;
    let sumProgress = 0;

    tasks.forEach((t) => {
      sumProgress += getTaskProgress(t);
      totalSub += t.subtasks.length;
      doneSub += t.subtasks.filter((s) => s.done).length;
    });

    const percent =
      totalTasks === 0
        ? 0
        : Math.min(100, Math.max(0, Math.round((sumProgress / totalTasks) * 100)));
    return { totalTasks, doneTasks, totalSub, doneSub, percent };
  }, [tasks]);

  // Computed per-member statistics for all active workspace members
  const memberStats = useMemo(() => {
    const record: Record<
      string,
      {
        memberTasks: ProjectTask[];
        taskNums: number[];
        doneCount: number;
        percent: number;
      }
    > = {};

    activeMemberNames.forEach((memberName) => {
      const memberTasks = tasks.filter((t) => t.assignees.includes(memberName));
      const taskNums = memberTasks.map((t) => t.id);
      const doneCount = memberTasks.filter((t) => t.status === 'Done').length;
      const sumProgress = memberTasks.reduce(
        (acc, t) => acc + getTaskProgress(t),
        0
      );
      const percent =
        memberTasks.length === 0
          ? 0
          : Math.min(
              100,
              Math.max(0, Math.round((sumProgress / memberTasks.length) * 100))
            );
      record[memberName] = { memberTasks, taskNums, doneCount, percent };
    });

    return record;
  }, [tasks, activeMemberNames]);

  // Filtered tasks for Checklist and Kanban views
  const filteredTasks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      const matchMember =
        filterMember === 'All' || t.assignees.includes(filterMember);
      const matchStatus = filterStatus === 'All' || t.status === filterStatus;
      const matchSearch =
        !query ||
        t.title.toLowerCase().includes(query) ||
        `#${t.id}` === query ||
        t.subtasks.some((s) => s.text.toLowerCase().includes(query)) ||
        t.assignees.some((a) => a.toLowerCase().includes(query));
      return matchMember && matchStatus && matchSearch;
    });
  }, [tasks, filterMember, filterStatus, searchQuery]);

  const isTaskBlocked = (task: ProjectTask): boolean => {
    if (!task.dependsOn || task.dependsOn.length === 0) return false;
    return task.dependsOn.some((depId) => {
      const depTask = tasks.find((t) => t.id === depId);
      return depTask && depTask.status !== 'Done';
    });
  };

  const toggleMemberCardFilter = (member: MemberName) => {
    setFilterMember((prev) => (prev === member ? 'All' : member));
  };

  const clearFilters = () => {
    setFilterMember('All');
    setFilterStatus('All');
    setSearchQuery('');
  };

  const toggleSubtask = (taskId: number, subtaskId: string) => {
    const nextTasks = tasks.map((task) => {
      if (task.id !== taskId) return task;
      const updatedSubtasks = task.subtasks.map((st) =>
        st.id === subtaskId ? { ...st, done: !st.done } : st
      );
      const allDone =
        updatedSubtasks.length > 0 && updatedSubtasks.every((s) => s.done);
      const someDone = updatedSubtasks.some((s) => s.done);
      let nextStatus = task.status;

      if (allDone && task.status !== 'Done') {
        nextStatus = 'Done';
      } else if (!allDone && someDone && task.status === 'To Do') {
        nextStatus = 'In Progress';
      } else if (!allDone && task.status === 'Done') {
        nextStatus = 'In Progress';
      }

      if (editingTaskId === taskId) {
        setModalStatus(nextStatus);
      }

      return {
        ...task,
        subtasks: updatedSubtasks,
        status: nextStatus,
      };
    });
    onTasksChange(nextTasks);
  };

  const updateTaskStatus = (taskId: number, newStatus: TaskStatus) => {
    const nextTasks = tasks.map((task) => {
      if (task.id !== taskId) return task;
      const updatedSubtasks =
        newStatus === 'Done'
          ? task.subtasks.map((s) => ({ ...s, done: true }))
          : task.subtasks;
      return {
        ...task,
        status: newStatus,
        subtasks: updatedSubtasks,
      };
    });
    onTasksChange(nextTasks);
    onShowToast(`Task #${taskId} moved to ${newStatus}`);
  };

  const openTaskModal = (taskId: number) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    setEditingTaskId(taskId);
    setModalTitle(task.title);
    setModalStatus(task.status);
    setModalPriority(task.priority || 'Medium');
    setModalDueDate(task.dueDate || '');
    setModalPhase(task.phase || workspacePhases[0] || 'Phase 1 - Planning');
    setIsModalCustomPhaseMode(false);
    setModalCustomPhaseInput('');
    const validAssignees = task.assignees.filter((a) =>
      activeMemberNames.includes(a)
    );
    setModalAssignees(
      validAssignees.length > 0
        ? validAssignees
        : [activeMemberNames[0] || task.assignees[0] || 'Owner']
    );
    setModalDependsOn(
      Array.isArray(task.dependsOn)
        ? task.dependsOn.filter(
            (depId) => depId !== taskId && tasks.some((t) => t.id === depId)
          )
        : []
    );
    setModalNotes(task.notes || '');
    setNewSubtaskInput('');
  };

  const closeTaskModal = () => {
    setEditingTaskId(null);
    setNewSubtaskInput('');
  };

  const editingTask = useMemo(
    () => tasks.find((t) => t.id === editingTaskId) || null,
    [tasks, editingTaskId]
  );

  const handleSaveTaskModal = () => {
    if (editingTaskId === null) return;
    const chosenPhase =
      isModalCustomPhaseMode && modalCustomPhaseInput.trim()
        ? modalCustomPhaseInput.trim()
        : modalPhase.trim() || workspacePhases[0] || 'Phase 1 - Planning';

    registerPhaseForWorkspace(chosenPhase);

    const sanitizedDeps = Array.from(
      new Set(
        modalDependsOn.filter(
          (depId) =>
            depId !== editingTaskId && tasks.some((t) => t.id === depId)
        )
      )
    ).sort((a, b) => a - b);

    const nextTasks = tasks.map((task) => {
      if (task.id !== editingTaskId) return task;
      const nextStatus = modalStatus;
      const updatedSubtasks =
        nextStatus === 'Done'
          ? task.subtasks.map((s) => ({ ...s, done: true }))
          : task.subtasks;
      return {
        ...task,
        title: modalTitle.trim() || task.title,
        status: nextStatus,
        priority: modalPriority,
        dueDate: modalDueDate,
        phase: chosenPhase,
        assignees:
          modalAssignees.length > 0 ? modalAssignees : task.assignees,
        dependsOn: sanitizedDeps,
        notes: modalNotes,
        subtasks: updatedSubtasks,
      };
    });
    onTasksChange(nextTasks);
    onShowToast(`Saved Task #${editingTaskId}`);
    closeTaskModal();
  };

  const handleAddSubtaskInModal = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = newSubtaskInput.trim();
    if (!text || editingTaskId === null) return;
    const nextTasks = tasks.map((task) => {
      if (task.id !== editingTaskId) return task;
      return {
        ...task,
        subtasks: [
          ...task.subtasks,
          {
            id: `custom-${Date.now()}`,
            text,
            done: false,
            isCustom: true,
          },
        ],
      };
    });
    onTasksChange(nextTasks);
    setNewSubtaskInput('');
  };

  const handleDeleteSubtaskInModal = (subtaskId: string) => {
    if (editingTaskId === null) return;
    const nextTasks = tasks.map((task) => {
      if (task.id !== editingTaskId) return task;
      return {
        ...task,
        subtasks: task.subtasks.filter((s) => s.id !== subtaskId),
      };
    });
    onTasksChange(nextTasks);
  };

  const handleRequestDeleteTask = (taskToDelete: ProjectTask) => {
    const idToDelete = taskToDelete.id;
    setConfirmDialog({
      isOpen: true,
      title: `Delete Task #${idToDelete}?`,
      message: `Are you sure you want to delete Task #${idToDelete} ("${taskToDelete.title}")?`,
      onConfirm: () => {
        const cleaned = tasks
          .filter((t) => t.id !== idToDelete)
          .map((t) => ({
            ...t,
            dependsOn: Array.isArray(t.dependsOn)
              ? t.dependsOn.filter((d) => d !== idToDelete)
              : [],
          }));
        onTasksChange(cleaned);
        if (editingTaskId === idToDelete) {
          closeTaskModal();
        }
        onShowToast(`Deleted Task #${idToDelete}`);
      },
    });
  };

  const handleCreateCustomTask = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;
    const chosenPhase =
      isNewTaskCustomPhaseMode && newTaskCustomPhaseInput.trim()
        ? newTaskCustomPhaseInput.trim()
        : newTaskPhase.trim() || workspacePhases[0] || 'Phase 1 - Planning';

    registerPhaseForWorkspace(chosenPhase);

    const nextId = tasks.reduce((max, t) => Math.max(max, t.id), 0) + 1;
    const firstSub = newTaskFirstSubtask.trim();
    const fallbackAssignee = activeMemberNames[0] || 'Owner';
    const validAssignees = newTaskAssignees.filter((a) =>
      activeMemberNames.includes(a)
    );
    const sanitizedDeps = Array.from(
      new Set(
        newTaskDependsOn.filter((depId) => tasks.some((t) => t.id === depId))
      )
    ).sort((a, b) => a - b);

    const newTask: ProjectTask = {
      id: nextId,
      title,
      assignees:
        validAssignees.length > 0 ? validAssignees : [fallbackAssignee],
      phase: chosenPhase,
      dependsOn: sanitizedDeps,
      status: 'To Do',
      priority: newTaskPriority,
      dueDate: newTaskDueDate,
      notes: '',
      isCustom: true,
      subtasks: firstSub
        ? [
            {
              id: `${nextId}-1`,
              text: firstSub,
              done: false,
              isCustom: true,
            },
          ]
        : [],
    };
    onTasksChange([...tasks, newTask]);
    setIsAddModalOpen(false);
    setNewTaskTitle('');
    setNewTaskDueDate('');
    setNewTaskPriority('Medium');
    setNewTaskDependsOn([]);
    setNewTaskAssignees([fallbackAssignee]);
    setNewTaskFirstSubtask('');
    setIsNewTaskCustomPhaseMode(false);
    setNewTaskCustomPhaseInput('');
    onShowToast(`Created Task #${nextId}`);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(tasks, null, 2)], {
      type: 'application/json',
    });
    const safeSlug =
      workspaceName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'workspace';
    triggerBlobDownload(blob, `${safeSlug}-planner-tasks.json`);
    onShowToast('Exported tasks JSON');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const result = evt.target?.result;
        if (typeof result !== 'string') throw new Error('Invalid file');
        const imported = JSON.parse(result);
        if (!Array.isArray(imported)) {
          throw new Error('Invalid format');
        }
        onTasksChange(imported);
        onShowToast('Imported tasks JSON');
      } catch {
        onShowToast('Invalid JSON file format');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetPlanner = () => {
    setConfirmDialog({
      isOpen: true,
      title: 'Reset Project Planner?',
      message: isDefaultWorkspace
        ? 'This will restore all 9 default tasks, clear custom notes, and reset all progress back to 0%.'
        : 'This will clear all tasks in this workspace and return it to a fresh empty state.',
      onConfirm: () => {
        onTasksChange(isDefaultWorkspace ? getDefaultTasks() : []);
        clearFilters();
        onShowToast(
          isDefaultWorkspace
            ? 'Planner reset to default'
            : 'Workspace tasks cleared'
        );
      },
    });
  };

  const renderAssigneeLine = (assignees: MemberName[]) => {
    const visibleAssignees = assignees.filter((name) =>
      activeMemberNames.includes(name)
    );
    const listToRender =
      visibleAssignees.length > 0
        ? visibleAssignees
        : [activeMemberNames[0] || 'Unassigned'];
    const isJoint = listToRender.length > 1;
    return (
      <div className="inline-flex items-center flex-wrap gap-1.5 text-xs font-semibold">
        {listToRender.map((name, idx) => {
          const m = getMemberMeta(name);
          return (
            <React.Fragment key={name}>
              {idx > 0 && (
                <span className="text-slate-400 dark:text-slate-600">+</span>
              )}
              <span
                className={`inline-flex items-center gap-1.5 ${m.textClass}`}
              >
                <span
                  className={`inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-bold ${m.avatarClass}`}
                >
                  {m.initials}
                </span>
                <span>{m.name}</span>
              </span>
            </React.Fragment>
          );
        })}
        {isJoint && (
          <>
            <span
              className="text-slate-400 dark:text-slate-600"
              aria-hidden="true"
            >
              ·
            </span>
            <span className="text-purple-600 dark:text-purple-300 font-semibold">
              Joint Task
            </span>
          </>
        )}
      </div>
    );
  };

  const subtitleMembersText =
    activeMembers.length > 0
      ? activeMembers.map((m) => m.name).join(', ')
      : 'No members';

  // Detect whether this is the default workspace still using the original 9-task database template
  const hasOriginalTemplatePipeline = useMemo(() => {
    if (!isDefaultWorkspace || tasks.length === 0) return false;
    const defaultStageIds = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const matchingOriginalCount = tasks.filter(
      (t) => !t.isCustom && defaultStageIds.has(t.id)
    ).length;
    return matchingOriginalCount >= 5;
  }, [isDefaultWorkspace, tasks]);

  // Dynamic Sequential Handoff Pipeline stages generated from current workspace tasks/phases/members
  const roadmapStagesToRender = useMemo(() => {
    if (tasks.length === 0) {
      return [];
    }

    if (hasOriginalTemplatePipeline) {
      return ROADMAP_STAGES.map((stage) => {
        const stageTasks = stage.taskIds
          .map((id) => tasks.find((t) => t.id === id))
          .filter((t): t is ProjectTask => Boolean(t));
        const dynamicOwners = Array.from(
          new Set(
            stageTasks.flatMap((t) =>
              t.assignees.filter((a) => activeMemberNames.includes(a))
            )
          )
        );
        const taskRangeText =
          stage.taskIds.length > 1
            ? `Tasks ${stage.taskIds[0]}–${stage.taskIds[stage.taskIds.length - 1]}`
            : `Task ${stage.taskIds[0]}`;
        const ownerText =
          dynamicOwners.length > 0
            ? `${dynamicOwners.join(' & ')} (${taskRangeText})`
            : stage.ownerLabel;
        return {
          label: stage.label,
          taskIds: stage.taskIds,
          ownerLabel: ownerText,
        };
      });
    }

    // Group dynamically by phases present in current tasks (preserving workspacePhases order)
    const phasesWithTasks = workspacePhases.filter((phase) =>
      tasks.some((t) => (t.phase || 'General') === phase)
    );

    const anyUnlistedPhases = Array.from(
      new Set(
        tasks
          .map((t) => t.phase || 'General')
          .filter((p) => !phasesWithTasks.includes(p))
      )
    );

    const orderedPhases = [...phasesWithTasks, ...anyUnlistedPhases];

    return orderedPhases.map((phase, idx) => {
      const phaseTasks = tasks.filter((t) => (t.phase || 'General') === phase);
      const owners = Array.from(
        new Set(
          phaseTasks.flatMap((t) => {
            const valid = t.assignees.filter((a) =>
              activeMemberNames.includes(a)
            );
            return valid.length > 0 ? valid : t.assignees;
          })
        )
      );
      const cleanPhaseTitle = phase.replace(/^Phase\s*\d+\s*[-:–]\s*/i, '');
      return {
        label: `Stage ${idx + 1}: ${cleanPhaseTitle || phase}`,
        taskIds: phaseTasks.map((t) => t.id),
        ownerLabel:
          owners.length > 0
            ? `${owners.join(', ')} (${phaseTasks.length} ${phaseTasks.length === 1 ? 'task' : 'tasks'})`
            : 'Unassigned',
      };
    });
  }, [
    tasks,
    hasOriginalTemplatePipeline,
    workspacePhases,
    activeMemberNames,
  ]);

  const pipelineSubtitleText = useMemo(() => {
    if (tasks.length === 0) {
      return `No tasks in ${workspaceName} yet — add tasks to build your handoff pipeline.`;
    }
    const summaryChain = roadmapStagesToRender
      .map((st) => {
        const shortOwner = st.ownerLabel.split(' (')[0];
        const idsText = st.taskIds.join(',');
        return `${shortOwner} (#${idsText})`;
      })
      .join(' → ');
    return `Live dependency tracker: ${summaryChain}`;
  }, [tasks.length, workspaceName, roadmapStagesToRender]);

  // Phases to render in Checklist View (includes all workspacePhases plus any custom phase on a task)
  const checklistPhasesToRender = useMemo(() => {
    const set = new Set<string>(workspacePhases);
    filteredTasks.forEach((t) => {
      if (t.phase) set.add(t.phase);
    });
    return Array.from(set);
  }, [workspacePhases, filteredTasks]);

  return (
    <div className="flex-1 min-w-0">
      {/* Workspace Header */}
      <div className="border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-11 h-11 rounded-xl bg-gradient-to-br ${wsPalette.headerIconClass} flex items-center justify-center shadow-lg shrink-0`}
            >
              <svg
                className="w-5 h-5 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <ellipse cx="12" cy="5" rx="9" ry="3" />
                <path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5" />
                <path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3" />
              </svg>
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                {workspaceName}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 flex items-center flex-wrap gap-1.5 mt-0.5">
                <span className={`font-semibold ${wsPalette.textClass}`}>
                  Team Project Planner
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">
                  {workspaceDescription ||
                    (isDefaultWorkspace
                      ? 'MySQL Relational Database Engineering'
                      : 'Collaborative Project Workspace')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{subtitleMembersText}</span>
              </p>
            </div>
          </div>

          {/* Header Actions — single horizontal row without awkward wrapping */}
          <div className="flex items-center flex-nowrap gap-1.5 sm:gap-2 overflow-x-auto pb-1 sm:pb-0 shrink-0">
            <button
              type="button"
              onClick={handleOpenAddModal}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer whitespace-nowrap shrink-0 ${wsPalette.primaryBtnClass}`}
            >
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
                  d="M12 4v16m8-8H4"
                />
              </svg>
              <span>+ Add Task</span>
            </button>

            {onOpenWorkspaceSettings && (
              <button
                type="button"
                onClick={onOpenWorkspaceSettings}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
                title="Customize Workspace Colors, Name, Description & Password"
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
                    d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01"
                  />
                </svg>
                <span>Customize</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Export Project Tasks as JSON"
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
              <span>Export Tasks</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Import Project Tasks from JSON"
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
                  d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M17 8l-5-5-5 5M12 3v12"
                />
              </svg>
              <span>Import Tasks</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImportJson}
              className="hidden"
            />

            <button
              type="button"
              onClick={handleResetPlanner}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-100 hover:bg-rose-50 hover:text-rose-600 dark:bg-slate-900 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Reset Planner Tasks"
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
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={onToggleDark}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 transition cursor-pointer shrink-0"
              title="Toggle Dark / Light Theme"
              aria-label="Toggle Dark / Light Theme"
            >
              {isDark ? (
                <svg
                  className="w-4 h-4 text-amber-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <circle cx="12" cy="12" r="5" />
                  <path
                    strokeLinecap="round"
                    d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"
                  />
                </svg>
              ) : (
                <svg
                  className="w-4 h-4 text-slate-700"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"
                  />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Planner Workspace Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Top Dashboard Summary */}
        <section className="kp-animate-fade-up space-y-4">
          {/* Overall Project Completion Card */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Overall Project Completion
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                  {overallStats.doneTasks} of {overallStats.totalTasks} tasks
                  done
                  {' · '}
                  {overallStats.doneSub} of {overallStats.totalSub} sub-tasks
                  checked
                </p>
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-3xl font-extrabold font-mono tabular-nums bg-gradient-to-r ${wsPalette.gradientBarClass} bg-clip-text text-transparent`}
                >
                  {overallStats.percent}%
                </span>
                <span className="text-xs font-medium text-slate-400">
                  complete
                </span>
              </div>
            </div>
            <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r ${wsPalette.gradientBarClass} transition-all duration-300`}
                style={{ width: `${overallStats.percent}%` }}
              />
            </div>
          </div>

          {/* Dynamic Clickable Team Member Progress Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {activeMembers.map((m, idx) => {
              const ms = memberStats[m.name] || {
                memberTasks: [],
                taskNums: [],
                doneCount: 0,
                percent: 0,
              };
              const isSelected = filterMember === m.name;
              const rawMember = workspaceMembers?.find(
                (wm) =>
                  (
                    wm.name ||
                    (wm as WorkspaceMember & { member_name?: string }).member_name ||
                    ''
                  ).toLowerCase() === m.name.toLowerCase()
              );
              const targetMemberId = rawMember?.id || m.name;

              return (
                <div
                  key={m.name}
                  style={{ animationDelay: `${idx * 40}ms` }}
                  onClick={() => toggleMemberCardFilter(m.name)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleMemberCardFilter(m.name);
                    }
                  }}
                  className={`kp-animate-fade-up text-left rounded-2xl bg-white dark:bg-slate-900 border p-4 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer hover:border-slate-300 dark:hover:border-slate-700 ${
                    isSelected
                      ? m.ringClass
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl ${m.avatarClass} font-bold text-xs flex items-center justify-center shadow-sm shrink-0`}
                      >
                        {m.initials}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm flex items-center gap-2">
                          <span className="truncate">{m.name}</span>
                          {isSelected && (
                            <span
                              className={`text-[11px] font-medium ${m.textClass} shrink-0`}
                            >
                              · Filtered
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {m.role}
                        </div>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold font-mono tabular-nums shrink-0">
                      {ms.percent}%
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mb-2.5">
                    <div
                      className={`h-full rounded-full ${m.barClass} transition-all duration-300`}
                      style={{ width: `${ms.percent}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span className="truncate mr-2">
                      Tasks:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {ms.taskNums.join(', ') || 'None'}
                      </strong>
                    </span>
                    <span className="shrink-0">
                      {ms.doneCount}/{ms.memberTasks.length} done
                    </span>
                  </div>

                  {onUpdateWorkspaceMember && (
                    <div
                      className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-slate-100 dark:border-slate-800/80"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Color
                      </span>
                      <div className="flex items-center gap-1">
                        {WORKSPACE_COLOR_KEYS.map((cKey) => {
                          const pal = COLOR_PALETTES[cKey];
                          const isColorActive = m.color === cKey;
                          return (
                            <button
                              key={cKey}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateWorkspaceMember(targetMemberId, {
                                  color: cKey,
                                });
                              }}
                              className={`w-4 h-4 rounded-full ${pal.swatchClass} cursor-pointer transition-transform flex items-center justify-center ${
                                isColorActive
                                  ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white dark:ring-offset-slate-900 scale-110'
                                  : 'opacity-65 hover:opacity-100 hover:scale-110'
                              }`}
                              title={`Set ${m.name}'s color to ${pal.label}`}
                              aria-label={`Set ${m.name}'s color to ${pal.label}`}
                            >
                              {isColorActive && (
                                <span className="text-[8px] text-white font-bold leading-none">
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
        </section>

        {/* Controls Bar: 3 Switchable Views + Search & Filters */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            {/* 3 Switchable Views */}
            <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 self-start">
              <button
                type="button"
                onClick={() => setActiveView('checklist')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeView === 'checklist'
                    ? `bg-white dark:bg-slate-800 ${wsPalette.textClass} shadow-sm`
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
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
                    d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                  />
                </svg>
                Checklist View
              </button>

              <button
                type="button"
                onClick={() => setActiveView('kanban')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeView === 'kanban'
                    ? `bg-white dark:bg-slate-800 ${wsPalette.textClass} shadow-sm`
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <rect x="3" y="4" width="5" height="16" rx="1" />
                  <rect x="10" y="4" width="5" height="10" rx="1" />
                  <rect x="17" y="4" width="4" height="13" rx="1" />
                </svg>
                Kanban Board
              </button>

              <button
                type="button"
                onClick={() => setActiveView('roadmap')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeView === 'roadmap'
                    ? `bg-white dark:bg-slate-800 ${wsPalette.textClass} shadow-sm`
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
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
                    d="M13 5l7 7-7 7M5 5l7 7-7 7"
                  />
                </svg>
                Workflow Roadmap
              </button>
            </div>

            {/* Search & Interactive Dynamic Member/Status Filters (No dangling pipe separator) */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
              <div className="relative">
                <svg
                  className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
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
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tasks..."
                  className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full sm:w-44"
                />
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-xs font-semibold text-slate-400 mr-1">
                  Member:
                </span>
                <button
                  type="button"
                  onClick={() => setFilterMember('All')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    filterMember === 'All'
                      ? `${wsPalette.activeFilterClass} shadow-sm`
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  All
                </button>
                {activeMembers.map((m) => {
                  const active = filterMember === m.name;
                  return (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => setFilterMember(m.name)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? `${m.activeFilterClass} shadow-sm`
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          active ? 'bg-white' : m.dotClass
                        }`}
                      />
                      <span>{m.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-xs font-semibold text-slate-400 mr-1">
                  Status:
                </span>
                {(['All', ...STATUSES] as const).map((s) => {
                  const active = filterStatus === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setFilterStatus(s)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Main Dynamic View Container */}
        <section className="min-h-[420px]">
          {/* VIEW 1: CHECKLIST VIEW */}
          {activeView === 'checklist' && (
            <>
              {tasks.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
                  <div
                    className={`w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br ${wsPalette.headerIconClass} flex items-center justify-center text-white shadow-md`}
                  >
                    <svg
                      className="w-6 h-6"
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
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    No tasks yet. Click &apos;+ Add Task&apos; to create your
                    first task.
                  </h3>
                  <p className="text-slate-500 dark:text-slate-400 text-sm max-w-md mx-auto">
                    This workspace starts with a clean slate. Create your first
                    project task, customize phases, or upload files in the
                    sidebar.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenAddModal}
                    className={`mt-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${wsPalette.primaryBtnClass}`}
                  >
                    + Add Task
                  </button>
                </div>
              ) : filteredTasks.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center">
                  <p className="text-slate-500 dark:text-slate-400 text-sm">
                    No tasks match the current filters.
                  </p>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className={`mt-3 px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${wsPalette.primaryBtnClass}`}
                  >
                    Clear Filters
                  </button>
                </div>
              ) : (
                <div className="space-y-7">
                  {checklistPhasesToRender.map((phase) => {
                    const phaseTasks = filteredTasks.filter(
                      (t) => (t.phase || workspacePhases[0]) === phase
                    );
                    if (phaseTasks.length === 0) return null;

                    return (
                      <div key={phase} className="space-y-3">
                        <div className="flex items-center gap-3">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            {phase}
                          </h3>
                          <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                          <span className="text-xs font-semibold font-mono tabular-nums text-slate-400">
                            {phaseTasks.length}{' '}
                            {phaseTasks.length === 1 ? 'task' : 'tasks'}
                          </span>
                        </div>

                        <div className="space-y-3">
                          {phaseTasks.map((task) => {
                            const depText = formatDependencies(task.dependsOn);
                            const blocked = isTaskBlocked(task);
                            const doneSub = task.subtasks.filter(
                              (s) => s.done
                            ).length;
                            const statusStyle =
                              STATUS_STYLES[task.status] ||
                              STATUS_STYLES['To Do'];
                            const priorityKey: TaskPriority =
                              task.priority || 'Medium';
                            const priorityStyle =
                              PRIORITY_STYLES[priorityKey] ||
                              PRIORITY_STYLES.Medium;
                            const dueAlert = getDueDateAlert(
                              task.dueDate,
                              task.status
                            );

                            return (
                              <div
                                key={task.id}
                                className="kp-animate-fade-up rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-200 hover:-translate-y-0.5"
                              >
                                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                                  <div className="space-y-1.5 flex-1">
                                    <div className="flex items-center flex-wrap gap-2">
                                      <span className="text-xs font-bold font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                        #{task.id}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => openTaskModal(task.id)}
                                        className={`text-left text-base font-bold text-slate-900 dark:text-slate-100 hover:${wsPalette.textClass} transition cursor-pointer`}
                                      >
                                        {task.title}
                                      </button>
                                      {task.priority && (
                                        <span
                                          className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${priorityStyle.badgeClass}`}
                                        >
                                          <span
                                            className={`w-1.5 h-1.5 rounded-full ${priorityStyle.dotClass}`}
                                          />
                                          {priorityKey}
                                        </span>
                                      )}
                                      {dueAlert && (
                                        <span
                                          className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${dueAlert.badgeClass}`}
                                        >
                                          {dueAlert.label}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
                                      {renderAssigneeLine(task.assignees)}

                                      {depText && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span
                                            className={`font-medium ${
                                              blocked
                                                ? 'text-rose-600 dark:text-rose-400'
                                                : 'text-slate-500 dark:text-slate-400'
                                            }`}
                                          >
                                            {blocked ? 'Waiting: ' : 'Ready: '}
                                            {depText}
                                          </span>
                                        </>
                                      )}

                                      {task.dueDate && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span
                                            className={`font-mono tabular-nums ${
                                              dueAlert?.level === 'overdue'
                                                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                                : ''
                                            }`}
                                          >
                                            Due {task.dueDate}
                                          </span>
                                        </>
                                      )}

                                      {task.notes && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              openTaskModal(task.id)
                                            }
                                            className={`${wsPalette.textClass} hover:underline font-medium cursor-pointer`}
                                          >
                                            Handoff notes attached
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <select
                                      value={task.status}
                                      onChange={(e) =>
                                        updateTaskStatus(
                                          task.id,
                                          e.target.value as TaskStatus
                                        )
                                      }
                                      aria-label={`Status for Task #${task.id}`}
                                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 ${statusStyle.selectClass}`}
                                    >
                                      {STATUSES.map((s) => (
                                        <option
                                          key={s}
                                          value={s}
                                          className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                        >
                                          {s}
                                        </option>
                                      ))}
                                    </select>

                                    <button
                                      type="button"
                                      onClick={() => openTaskModal(task.id)}
                                      className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
                                      title="Edit Task & Handoff Notes"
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
                                          d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                        />
                                      </svg>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleRequestDeleteTask(task)
                                      }
                                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/60 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition cursor-pointer"
                                      title="Delete Task"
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

                                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                                  <div className="flex items-center justify-between mb-1.5 px-2">
                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                      Sub-tasks
                                    </span>
                                    <span className="text-[11px] font-medium font-mono tabular-nums text-slate-400">
                                      {doneSub}/{task.subtasks.length} completed
                                    </span>
                                  </div>

                                  <div className="space-y-0.5">
                                    {task.subtasks.map((st) => (
                                      <label
                                        key={st.id}
                                        className="flex items-start gap-2.5 py-1.5 px-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={st.done}
                                          onChange={() =>
                                            toggleSubtask(task.id, st.id)
                                          }
                                          className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                        />
                                        <span
                                          className={`text-xs sm:text-sm ${
                                            st.done
                                              ? 'line-through text-slate-400 dark:text-slate-500'
                                              : 'text-slate-700 dark:text-slate-300'
                                          }`}
                                        >
                                          {st.text}
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* VIEW 2: KANBAN BOARD VIEW */}
          {activeView === 'kanban' && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {STATUSES.map((status) => {
                const colTasks = filteredTasks.filter(
                  (t) => t.status === status
                );
                const isDragTarget = dragOverStatus === status;

                return (
                  <div
                    key={status}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverStatus(status);
                    }}
                    onDragLeave={() => setDragOverStatus(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverStatus(null);
                      if (draggedTaskId !== null) {
                        updateTaskStatus(draggedTaskId, status);
                        setDraggedTaskId(null);
                      }
                    }}
                    className={`rounded-2xl bg-slate-100/80 dark:bg-slate-900/50 border p-3.5 flex flex-col min-h-[440px] transition ${
                      isDragTarget
                        ? 'border-indigo-500 bg-indigo-500/5'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between px-1 mb-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        {status}
                      </h3>
                      <span className="text-xs font-bold font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {colTasks.length}
                      </span>
                    </div>

                    <div className="space-y-3 flex-1">
                      {colTasks.length === 0 ? (
                        <div className="h-24 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-xs text-slate-400">
                          Drop task here
                        </div>
                      ) : (
                        colTasks.map((task) => {
                          const doneSub = task.subtasks.filter(
                            (s) => s.done
                          ).length;
                          const depText = formatDependencies(task.dependsOn);
                          const priorityKey: TaskPriority =
                            task.priority || 'Medium';
                          const priorityStyle =
                            PRIORITY_STYLES[priorityKey] ||
                            PRIORITY_STYLES.Medium;
                          const dueAlert = getDueDateAlert(
                            task.dueDate,
                            task.status
                          );

                          return (
                            <div
                              key={task.id}
                              draggable
                              onDragStart={() => setDraggedTaskId(task.id)}
                              onDragEnd={() => {
                                setDraggedTaskId(null);
                                setDragOverStatus(null);
                              }}
                              className="kp-animate-fade-up rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 hover:border-indigo-500/50 cursor-grab active:cursor-grabbing transition-all duration-200 hover:-translate-y-0.5 space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center flex-wrap gap-1.5">
                                  <span className="text-xs font-bold font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                    #{task.id}
                                  </span>
                                  {task.priority && (
                                    <span
                                      className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${priorityStyle.badgeClass}`}
                                    >
                                      {priorityKey}
                                    </span>
                                  )}
                                  {dueAlert && (
                                    <span
                                      className={`inline-flex items-center text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${dueAlert.badgeClass}`}
                                    >
                                      {dueAlert.label}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openTaskModal(task.id)}
                                    className="text-slate-400 hover:text-indigo-500 transition cursor-pointer"
                                    title="Open Details"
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
                                        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                                      />
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                                      />
                                    </svg>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRequestDeleteTask(task)
                                    }
                                    className="text-slate-400 hover:text-rose-500 transition cursor-pointer"
                                    title="Delete Task"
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

                              <button
                                type="button"
                                onClick={() => openTaskModal(task.id)}
                                className={`text-left font-semibold text-sm leading-snug hover:${wsPalette.textClass} transition cursor-pointer block w-full`}
                              >
                                {task.title}
                              </button>

                              {renderAssigneeLine(task.assignees)}

                              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1 font-mono tabular-nums">
                                <span>
                                  {doneSub}/{task.subtasks.length} sub-tasks
                                </span>
                                {task.dueDate && (
                                  <span
                                    className={
                                      dueAlert?.level === 'overdue'
                                        ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                        : ''
                                    }
                                  >
                                    Due {task.dueDate}
                                  </span>
                                )}
                              </div>

                              {depText && (
                                <div className="text-[11px] text-slate-400 truncate">
                                  {depText}
                                </div>
                              )}

                              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
                                {STATUSES.map((s) => (
                                  <button
                                    key={s}
                                    type="button"
                                    onClick={() => updateTaskStatus(task.id, s)}
                                    className={`flex-1 py-1 rounded-md text-[10px] font-semibold transition cursor-pointer whitespace-nowrap ${
                                      task.status === s
                                        ? wsPalette.activeFilterClass
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                                    }`}
                                    title={`Move to ${s}`}
                                  >
                                    {s === 'In Progress' ? 'Prog' : s}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* VIEW 3: WORKFLOW ROADMAP VIEW */}
          {activeView === 'roadmap' && (
            <div className="kp-animate-fade-up rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold">
                    Sequential Handoff Pipeline
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    {pipelineSubtitleText}
                  </p>
                </div>
                {tasks.length > 0 && (
                  <span className="text-xs text-slate-400">
                    Click any task card to inspect or update status
                  </span>
                )}
              </div>

              {tasks.length === 0 ? (
                <div className="rounded-2xl bg-slate-50/70 dark:bg-slate-950/60 border border-dashed border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
                  <div
                    className={`w-11 h-11 mx-auto rounded-2xl bg-gradient-to-br ${wsPalette.headerIconClass} flex items-center justify-center text-white shadow-md`}
                  >
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 5l7 7-7 7M5 5l7 7-7 7"
                      />
                    </svg>
                  </div>
                  <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    No tasks yet. Click &apos;+ Add Task&apos; to create your
                    first task.
                  </h4>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Your Sequential Handoff Pipeline is generated dynamically
                    from this workspace&apos;s actual phases, tasks, and assigned
                    members.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenAddModal}
                    className={`mt-1 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${wsPalette.primaryBtnClass}`}
                  >
                    + Add Task
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto pb-3">
                  <div className="flex flex-col lg:flex-row items-stretch gap-1">
                    {roadmapStagesToRender.map((stage, idx) => {
                      const stageTasks = stage.taskIds
                        .map((id) => tasks.find((t) => t.id === id))
                        .filter((t): t is ProjectTask => Boolean(t));

                      const allDone =
                        stageTasks.length > 0 &&
                        stageTasks.every((t) => t.status === 'Done');
                      const anyInProgress = stageTasks.some(
                        (t) =>
                          t.status === 'In Progress' || t.status === 'Review'
                      );
                      const prevStage =
                        idx > 0 ? roadmapStagesToRender[idx - 1] : null;
                      const prevDone =
                        !prevStage ||
                        prevStage.taskIds.every((id) => {
                          const pt = tasks.find((t) => t.id === id);
                          return pt && pt.status === 'Done';
                        });

                      let stageBorder =
                        'border-slate-200 dark:border-slate-800';
                      let stageStateText =
                        stageTasks.length === 0 ? 'Empty' : 'Blocked';
                      let stageStateColor =
                        stageTasks.length === 0
                          ? 'text-slate-400'
                          : 'text-rose-600 dark:text-rose-400';

                      if (allDone) {
                        stageBorder =
                          'border-emerald-500/60 bg-emerald-500/5';
                        stageStateText = 'Completed';
                        stageStateColor =
                          'text-emerald-600 dark:text-emerald-400';
                      } else if (anyInProgress) {
                        stageBorder = 'border-sky-500/60 bg-sky-500/5';
                        stageStateText = 'Active';
                        stageStateColor = 'text-sky-600 dark:text-sky-400';
                      } else if (prevDone && stageTasks.length > 0) {
                        stageBorder = 'border-indigo-500/60 bg-indigo-500/5';
                        stageStateText = 'Ready Now';
                        stageStateColor =
                          'text-indigo-600 dark:text-indigo-400';
                      }

                      return (
                        <div
                          key={stage.label}
                          className="flex flex-col lg:flex-row items-stretch"
                        >
                          <div
                            className={`w-full lg:w-64 h-full shrink-0 rounded-2xl border-2 ${stageBorder} bg-white dark:bg-slate-900/90 p-4 flex flex-col justify-between gap-3`}
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 leading-snug">
                                  {stage.label}
                                </span>
                                <span
                                  className={`text-[11px] font-bold ${stageStateColor} whitespace-nowrap shrink-0`}
                                >
                                  {stageStateText}
                                </span>
                              </div>

                              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                {stage.ownerLabel}
                              </div>
                            </div>

                            <div className="space-y-2 flex-1 flex flex-col justify-start">
                              {stageTasks.length === 0 ? (
                                <div className="text-xs text-slate-400 italic py-2">
                                  No tasks in this stage yet.
                                </div>
                              ) : (
                                stageTasks.map((t) => {
                                  const stStyle =
                                    STATUS_STYLES[t.status] ||
                                    STATUS_STYLES['To Do'];
                                  return (
                                    <button
                                      key={t.id}
                                      type="button"
                                      onClick={() => openTaskModal(t.id)}
                                      className="w-full text-left p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 transition flex items-center justify-between gap-2 cursor-pointer"
                                    >
                                      <div className="min-w-0">
                                        <div className="text-xs font-bold truncate font-mono tabular-nums">
                                          #{t.id}{' '}
                                          <span className="font-sans">
                                            {t.title}
                                          </span>
                                        </div>
                                        <div className="mt-1">
                                          {renderAssigneeLine(t.assignees)}
                                        </div>
                                      </div>
                                      <span
                                        className={`shrink-0 text-[11px] font-semibold ${stStyle.textClass}`}
                                      >
                                        {t.status}
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>

                          {idx < roadmapStagesToRender.length - 1 && (
                            <div className="flex items-center justify-center py-2 lg:py-0 lg:px-1.5 shrink-0 self-center">
                              <svg
                                className={`w-5 h-5 ${
                                  allDone
                                    ? 'text-emerald-500'
                                    : 'text-slate-300 dark:text-slate-700'
                                } rotate-90 lg:rotate-0 transition-colors`}
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M13 7l5 5m0 0l-5 5m5-5H6"
                                />
                              </svg>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Task Details & Editing Modal */}
      {editingTask && (
        <div
          className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
          onClick={closeTaskModal}
        >
          <div
            className="kp-animate-modal-card w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-bold font-mono tabular-nums px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  Task #{editingTask.id}
                </span>
                {modalAssignees.length > 1 && (
                  <span className="text-xs font-semibold text-purple-600 dark:text-purple-300">
                    · Joint Collaboration Task
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={closeTaskModal}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close Task Modal"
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

            <div className="p-6 space-y-5">
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Task Title
                </label>
                <input
                  type="text"
                  value={modalTitle}
                  onChange={(e) => setModalTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Status
                  </label>
                  <select
                    value={modalStatus}
                    onChange={(e) =>
                      setModalStatus(e.target.value as TaskStatus)
                    }
                    className="w-full pl-3 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-medium truncate focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Priority
                  </label>
                  <select
                    value={modalPriority}
                    onChange={(e) =>
                      setModalPriority(e.target.value as TaskPriority)
                    }
                    className="w-full pl-3 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-medium truncate focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Target Due Date
                  </label>
                  <input
                    type="date"
                    value={modalDueDate}
                    onChange={(e) => setModalDueDate(e.target.value)}
                    style={{ colorScheme: isDark ? 'dark' : 'light' }}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Phase
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setIsModalCustomPhaseMode((prev) => !prev)
                      }
                      className={`text-[11px] font-semibold hover:underline cursor-pointer ${wsPalette.textClass}`}
                    >
                      {isModalCustomPhaseMode
                        ? 'Choose existing'
                        : '+ Custom phase'}
                    </button>
                  </div>
                  {isModalCustomPhaseMode ? (
                    <input
                      type="text"
                      value={modalCustomPhaseInput}
                      onChange={(e) => setModalCustomPhaseInput(e.target.value)}
                      placeholder="Type new phase name..."
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  ) : (
                    <select
                      value={modalPhase}
                      onChange={(e) => setModalPhase(e.target.value)}
                      className="w-full pl-3 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-medium truncate focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {workspacePhases.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  Assignees
                </label>
                <div className="flex flex-wrap gap-2">
                  {activeMembers.map((m) => {
                    const checked = modalAssignees.includes(m.name);
                    return (
                      <button
                        key={m.name}
                        type="button"
                        onClick={() => {
                          setModalAssignees((prev) =>
                            prev.includes(m.name)
                              ? prev.length > 1
                                ? prev.filter((a) => a !== m.name)
                                : prev
                              : [...prev, m.name]
                          );
                        }}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                          checked
                            ? m.activeFilterClass
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <span>{m.initials}</span>
                        <span>{m.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dependencies ("Depends On") Interactive Picker */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Depends On (Prerequisite Tasks)
                  </label>
                  {modalDependsOn.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setModalDependsOn([])}
                      className="text-[11px] font-semibold text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      Clear dependencies
                    </button>
                  )}
                </div>
                {tasks.filter((t) => t.id !== editingTask.id).length === 0 ? (
                  <div className="text-xs text-slate-400 italic">
                    No other tasks available in this workspace yet.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    {tasks
                      .filter((t) => t.id !== editingTask.id)
                      .map((candidate) => {
                        const selected = modalDependsOn.includes(candidate.id);
                        return (
                          <button
                            key={candidate.id}
                            type="button"
                            onClick={() =>
                              setModalDependsOn((prev) =>
                                prev.includes(candidate.id)
                                  ? prev.filter((id) => id !== candidate.id)
                                  : [...prev, candidate.id]
                              )
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition cursor-pointer max-w-full ${
                              selected
                                ? `${wsPalette.activeFilterClass} border-transparent`
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                            }`}
                          >
                            <span className="font-mono font-bold shrink-0">
                              #{candidate.id}
                            </span>
                            <span className="truncate max-w-[180px]">
                              {candidate.title}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Sub-tasks
                  </label>
                  <span className="text-xs font-medium font-mono tabular-nums text-slate-400">
                    {editingTask.subtasks.filter((s) => s.done).length} /{' '}
                    {editingTask.subtasks.length} done
                  </span>
                </div>

                <div className="space-y-2 mb-3">
                  {editingTask.subtasks.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                    >
                      <label className="flex items-center gap-2.5 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={st.done}
                          onChange={() =>
                            toggleSubtask(editingTask.id, st.id)
                          }
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                        <span
                          className={`text-sm ${
                            st.done ? 'line-through text-slate-400' : ''
                          }`}
                        >
                          {st.text}
                        </span>
                      </label>
                      {st.isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSubtaskInModal(st.id)}
                          className="text-xs text-rose-500 hover:text-rose-400 font-semibold px-1.5 py-0.5 rounded cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtaskInput}
                    onChange={(e) => setNewSubtaskInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSubtaskInModal();
                      }
                    }}
                    placeholder="Add a new custom sub-task..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddSubtaskInModal()}
                    className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${wsPalette.primaryBtnClass}`}
                  >
                    Add
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Handoff Notes &amp; Links (draw.io, GitHub, Google Doc)
                </label>
                <textarea
                  rows={3}
                  value={modalNotes}
                  onChange={(e) => setModalNotes(e.target.value)}
                  placeholder="Paste diagram link, repo URL, or handoff notes for the next teammate..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => handleRequestDeleteTask(editingTask)}
                  className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition cursor-pointer"
                >
                  Delete Task
                </button>
                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeTaskModal}
                    className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTaskModal}
                    className={`px-5 py-2 rounded-xl text-sm font-semibold shadow-sm transition cursor-pointer ${wsPalette.primaryBtnClass}`}
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Custom Task Modal */}
      {isAddModalOpen && (
        <div
          className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
          onClick={() => setIsAddModalOpen(false)}
        >
          <div
            className="kp-animate-modal-card w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold">Add Custom Project Task</h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close Add Task Modal"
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

            <form onSubmit={handleCreateCustomTask} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Task Title
                </label>
                <input
                  type="text"
                  required
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="e.g., Design API Schema & Endpoints"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="min-w-0">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Phase
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setIsNewTaskCustomPhaseMode((prev) => !prev)
                      }
                      className={`text-[11px] font-semibold hover:underline cursor-pointer ${wsPalette.textClass}`}
                    >
                      {isNewTaskCustomPhaseMode
                        ? 'Choose existing'
                        : '+ Custom'}
                    </button>
                  </div>
                  {isNewTaskCustomPhaseMode ? (
                    <input
                      type="text"
                      required
                      value={newTaskCustomPhaseInput}
                      onChange={(e) =>
                        setNewTaskCustomPhaseInput(e.target.value)
                      }
                      placeholder="e.g., Phase 1 - Research"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  ) : (
                    <select
                      value={newTaskPhase}
                      onChange={(e) => setNewTaskPhase(e.target.value)}
                      className="w-full pl-3 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm truncate focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {workspacePhases.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Priority
                  </label>
                  <select
                    value={newTaskPriority}
                    onChange={(e) =>
                      setNewTaskPriority(e.target.value as TaskPriority)
                    }
                    className="w-full pl-3 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm truncate focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Target Due Date
                  </label>
                  <input
                    type="date"
                    value={newTaskDueDate}
                    onChange={(e) => setNewTaskDueDate(e.target.value)}
                    style={{ colorScheme: isDark ? 'dark' : 'light' }}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  Assign To (select one or more)
                </label>
                <div className="flex flex-wrap gap-2">
                  {activeMembers.map((m) => {
                    const checked = newTaskAssignees.includes(m.name);
                    return (
                      <button
                        key={m.name}
                        type="button"
                        onClick={() =>
                          setNewTaskAssignees((prev) =>
                            prev.includes(m.name)
                              ? prev.length > 1
                                ? prev.filter((a) => a !== m.name)
                                : prev
                              : [...prev, m.name]
                          )
                        }
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                          checked
                            ? m.activeFilterClass
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <span>{m.initials}</span>
                        <span>{m.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {tasks.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Depends On (Optional Prerequisite Tasks)
                    </label>
                    {newTaskDependsOn.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setNewTaskDependsOn([])}
                        className="text-[11px] font-semibold text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    {tasks.map((candidate) => {
                      const selected = newTaskDependsOn.includes(candidate.id);
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          onClick={() =>
                            setNewTaskDependsOn((prev) =>
                              prev.includes(candidate.id)
                                ? prev.filter((id) => id !== candidate.id)
                                : [...prev, candidate.id]
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition cursor-pointer max-w-full ${
                            selected
                              ? `${wsPalette.activeFilterClass} border-transparent`
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                          }`}
                        >
                          <span className="font-mono font-bold shrink-0">
                            #{candidate.id}
                          </span>
                          <span className="truncate max-w-[160px]">
                            {candidate.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Initial Sub-task (optional)
                </label>
                <input
                  type="text"
                  value={newTaskFirstSubtask}
                  onChange={(e) => setNewTaskFirstSubtask(e.target.value)}
                  placeholder="e.g., Draft initial checklist item"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-5 py-2 rounded-xl text-sm font-semibold shadow-sm transition cursor-pointer ${wsPalette.primaryBtnClass}`}
                >
                  Create Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmDialog.isOpen && (
        <div
          className="kp-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
          onClick={() =>
            setConfirmDialog((prev) => ({ ...prev, isOpen: false }))
          }
        >
          <div
            className="kp-animate-modal-card w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">{confirmDialog.title}</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {confirmDialog.message}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() =>
                  setConfirmDialog((prev) => ({ ...prev, isOpen: false }))
                }
                className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmDialog.onConfirm();
                  setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
                }}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
