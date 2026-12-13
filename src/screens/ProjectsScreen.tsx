import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Briefcase,
  Calendar,
  Flag,
  Trash2,
  Archive,
  ArchiveRestore,
  Pencil,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronUp,
  Paperclip,
  StickyNote,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t, type TranslationKey } from '@/lib/i18n';
import { uid, type Project, type ProjectStatus, type ProjectPriority, type ProjectTask } from '@/lib/dataStore';
import { EmptyState } from '@/components/EmptyState';
import { Modal } from '@/components/Modal';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { importFile, downloadStoredFile, formatBytes } from '@/lib/fileService';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { CustomSelect } from '@/components/CustomSelect';
import { DatePickerSheet } from '@/components/DatePickerSheet';

const STATUS_KEYS: Record<ProjectStatus, TranslationKey> = {
  planning: 'planning',
  active: 'active',
  'on-hold': 'onHold',
  completed: 'completed',
  archived: 'archived',
};

const PRIORITY_KEYS: Record<ProjectPriority, TranslationKey> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  critical: 'critical',
};

const STATUS_COLOR: Record<ProjectStatus, string> = {
  planning: 'bg-sky-500/10 text-sky-500',
  active: 'bg-emerald-500/10 text-emerald-500',
  'on-hold': 'bg-amber-500/10 text-amber-500',
  completed: 'bg-accent-500/10 text-accent-500',
  archived: 'bg-surface-500/10 text-surface-400',
};

const PRIORITY_COLOR: Record<ProjectPriority, string> = {
  low: 'text-surface-400',
  medium: 'text-sky-500',
  high: 'text-amber-500',
  critical: 'text-red-500',
};

export function taskProgress(tasks: ProjectTask[]): { done: number; total: number; pct: number } {
  let done = 0;
  let total = 0;
  const count = (list: ProjectTask[]) => {
    for (const task of list) {
      total += 1;
      if (task.done) done += 1;
      count(task.children);
    }
  };
  count(tasks);
  return { done, total, pct: total === 0 ? 0 : Math.round((done / total) * 100) };
}

export function ProjectsPage() {
  const { data, mutate, files, setFiles, showToast, logActivity } = useApp();
  const lang = data.language;
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [attachTarget, setAttachTarget] = useState<Project | null>(null);
  const attachInputRef = React.useRef<HTMLInputElement>(null);

  const projects = useMemo(() => {
    let list = [...data.projects].sort((a, b) => b.updatedAt - a.updatedAt);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
    }
    if (statusFilter !== 'all') list = list.filter((p) => p.status === statusFilter);
    return list;
  }, [data.projects, query, statusFilter]);

  async function saveProject(p: Project) {
    const saved = await mutate((d) => {
      const exists = d.projects.some((x) => x.id === p.id);
      const next = exists ? d.projects.map((x) => (x.id === p.id ? p : x)) : [p, ...d.projects];
      return { ...d, projects: next };
    });
    if (!saved) return;
    showToast(editing ? t(lang, 'projectUpdated') : t(lang, 'projectCreated'));
    void logActivity(editing ? 'update' : 'create', p.name, t(lang, 'projectDetails'));
    setEditorOpen(false);
    setEditing(null);
  }

  function updateProject(id: string, patch: Partial<Project>) {
    void mutate((d) => ({
      ...d,
      projects: d.projects.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)),
    }));
  }

  function newTask(title: string): ProjectTask {
    return { id: uid('task'), title, done: false, children: [] };
  }

  const attachProject = attachTarget;
  const attachFiles = attachProject
    ? files.filter((f) => attachProject.attachmentIds.includes(f.id))
    : [];

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => {
            setEditing(null);
            setEditorOpen(true);
          }}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent-600 hover:bg-accent-700 text-white text-sm font-medium transition-colors"
        >
          <Plus size={16} />
          {t(lang, 'newProject')}
        </button>
        <div className="relative flex-1 min-w-40">
          <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-surface-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, 'searchPlaceholder')}
            className="w-full glass rounded-xl py-2.5 ps-9 pe-3 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          />
        </div>
        <CustomSelect
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as typeof statusFilter)}
          ariaLabel={t(lang, 'status')}
          options={[
            { value: 'all', label: t(lang, 'all') },
            ...(Object.keys(STATUS_KEYS) as ProjectStatus[]).map((s) => ({
              value: s,
              label: t(lang, STATUS_KEYS[s]),
            })),
          ]}
          className="glass rounded-xl px-3 py-2.5 text-sm cursor-pointer bg-transparent flex items-center gap-2 shrink-0"
        />
      </div>

      {projects.length === 0 ? (
        <EmptyState title={t(lang, 'noProjects')} message={t(lang, 'emptyProjects')} icon={<Briefcase size={28} />} />
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {projects.map((p) => {
            const prog = taskProgress(p.tasks);
            const isOpen = expanded === p.id;
            return (
              <article key={p.id} className="glass rounded-2xl p-5 flex flex-col gap-3 animate-fade-up">
                <div className="flex items-start justify-between gap-2">
                  <button
                    className="text-start min-w-0"
                    onClick={() => setExpanded(isOpen ? null : p.id)}
                  >
                    <h3 className="font-semibold text-sm truncate hover:text-accent-500 transition-colors">{p.name}</h3>
                    <p className="text-xs text-surface-400 mt-0.5 line-clamp-2">{p.description || '—'}</p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button onClick={() => { setEditing(p); setEditorOpen(true); }} className="p-1.5 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800" aria-label={t(lang, 'edit')}>
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => updateProject(p.id, { status: p.status === 'archived' ? 'active' : 'archived' })}
                      className="p-1.5 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800"
                      aria-label={p.status === 'archived' ? t(lang, 'restore') : t(lang, 'archive')}
                    >
                      {p.status === 'archived' ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                    </button>
                    <button onClick={() => setDeleteTarget(p)} className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-500" aria-label={t(lang, 'delete')}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap text-[11px]">
                  <span className={`px-2 py-0.5 rounded-full font-medium ${STATUS_COLOR[p.status]}`}>
                    {t(lang, STATUS_KEYS[p.status])}
                  </span>
                  <span className={`flex items-center gap-1 ${PRIORITY_COLOR[p.priority]}`}>
                    <Flag size={11} />
                    {t(lang, PRIORITY_KEYS[p.priority])}
                  </span>
                  {p.category && <span className="px-2 py-0.5 rounded-full bg-surface-500/10 text-surface-400">{p.category}</span>}
                </div>

                <div className="flex items-center gap-3 text-[11px] text-surface-400">
                  <span className="flex items-center gap-1">
                    <Calendar size={11} />
                    {p.startDate || '—'} → {p.dueDate || '—'}
                  </span>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-surface-400">
                      {t(lang, 'progress')}: {prog.pct}% ({prog.done}/{prog.total})
                    </span>
                    <button onClick={() => setExpanded(isOpen ? null : p.id)} className="text-accent-500 flex items-center gap-1">
                      {t(lang, 'tasks')}
                      {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>
                  <div className="h-1.5 rounded-full bg-surface-200 dark:bg-surface-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-linear-to-r from-accent-500 to-sky-400 transition-all duration-500"
                      style={{ width: `${prog.pct}%` }}
                    />
                  </div>
                </div>

                {isOpen && (
                  <TaskEditor
                    project={p}
                    lang={lang}
                    onToggle={(taskId, chain, done) => {
                      const tasks = toggleTask(p.tasks, chain, taskId, done);
                      updateProject(p.id, { tasks });
                    }}
                    onAdd={(title, parentChain) => {
                      const tasks = addTask(p.tasks, parentChain, newTask(title));
                      updateProject(p.id, { tasks });
                    }}
                    onDelete={(chain) => {
                      const tasks = removeTask(p.tasks, chain);
                      updateProject(p.id, { tasks });
                    }}
                  />
                )}

                <div className="flex items-center justify-between pt-1 border-t border-surface-100 dark:border-surface-800/60">
                  <button
                    onClick={() => {
                      setAttachTarget(p);
                    }}
                    className="flex items-center gap-1.5 text-[11px] text-surface-400 hover:text-accent-500 transition-colors"
                  >
                    <Paperclip size={12} />
                    {t(lang, 'attachments')} ({p.attachmentIds.length})
                  </button>
                  {p.notes && (
                    <span className="flex items-center gap-1 text-[11px] text-surface-400 truncate max-w-40" title={p.notes}>
                      <StickyNote size={12} />
                      {p.notes.slice(0, 30)}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Project editor */}
      <ProjectEditor
        open={editorOpen}
        project={editing}
        onClose={() => {
          setEditorOpen(false);
          setEditing(null);
        }}
        onSave={saveProject}
      />

      {/* Attachments modal */}
      <Modal open={!!attachProject} onClose={() => setAttachTarget(null)} title={`${t(lang, 'attachments')} — ${attachProject?.name || ''}`}>
        <input
          ref={attachInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={async (e) => {
            if (!attachProject || !e.target.files) return;
            const ids: string[] = [];
            for (const file of Array.from(e.target.files)) {
              const res = await importFile(file, 'project', null);
              if (res.ok && res.file) ids.push(res.file.id);
            }
            updateProject(attachProject.id, { attachmentIds: [...attachProject.attachmentIds, ...ids] });
            e.target.value = '';
          }}
        />
        <button
          onClick={() => attachInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-surface-300 dark:border-surface-700 text-sm text-surface-400 hover:border-accent-500/50 hover:text-accent-500 transition-colors"
        >
          <Paperclip size={16} />
          {t(lang, 'attachFiles')}
        </button>
        <ul className="mt-4 space-y-1">
          {attachFiles.map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-surface-100/60 dark:hover:bg-surface-800/40">
              <FileTypeIcon name={f.name} size={16} />
              <span className="text-sm flex-1 truncate">{f.name}</span>
              <span className="text-[10px] text-surface-400">{formatBytes(f.size)}</span>
              <button onClick={() => void downloadStoredFile(f.id)} className="p-1 text-accent-500" aria-label={t(lang, 'download')}>
                ↓
              </button>
              <button
                onClick={() => {
                  if (!attachProject) return;
                  updateProject(attachProject.id, { attachmentIds: attachProject.attachmentIds.filter((x) => x !== f.id) });
                }}
                className="p-1 text-red-500"
                aria-label={t(lang, 'delete')}
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
          {attachFiles.length === 0 && <p className="text-sm text-surface-400 text-center py-4">{t(lang, 'noFilesHere')}</p>}
        </ul>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title={t(lang, 'deleteProject')}
        message={`${t(lang, 'confirmProjectDelete')} — ${deleteTarget?.name || ''}`}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const saved = await mutate((d) => ({ ...d, projects: d.projects.filter((x) => x.id !== deleteTarget.id) }));
          if (!saved) return;
          showToast(t(lang, 'projectDeleted'));
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

type TaskChain = string[];

function toggleTask(tasks: ProjectTask[], chain: TaskChain, taskId: string, done: boolean): ProjectTask[] {
  return tasks.map((task) => {
    if (chain.length === 0) {
      if (task.id !== taskId) return task;
      const flip = (tk: ProjectTask): ProjectTask => ({
        ...tk,
        done,
        children: tk.children.map(flip),
      });
      return flip(task);
    }
    if (task.id !== chain[0]) return task;
    return { ...task, children: toggleTask(task.children, chain.slice(1), taskId, done) };
  });
}

function addTask(tasks: ProjectTask[], parentChain: TaskChain, newT: ProjectTask): ProjectTask[] {
  if (parentChain.length === 0) return [...tasks, newT];
  return tasks.map((task, i) => {
    void i;
    if (task.id !== parentChain[0]) return task;
    return { ...task, children: addTask(task.children, parentChain.slice(1), newT) };
  });
}

function removeTask(tasks: ProjectTask[], chain: TaskChain): ProjectTask[] {
  if (chain.length === 0) return tasks;
  if (chain.length === 1) return tasks.filter((tk) => tk.id !== chain[0]);
  return tasks.map((tk) => (tk.id === chain[0] ? { ...tk, children: removeTask(tk.children, chain.slice(1)) } : tk));
}

function TaskEditor({
  project,
  lang,
  onToggle,
  onAdd,
  onDelete,
}: {
  project: Project;
  lang: 'ar' | 'fr';
  onToggle: (taskId: string, chain: TaskChain, done: boolean) => void;
  onAdd: (title: string, parentChain: TaskChain) => void;
  onDelete: (chain: TaskChain) => void;
}) {
  const [newTitles, setNewTitles] = useState<Record<string, string>>({});
  const rootKey = '__root__';

  function renderTasks(list: ProjectTask[], chain: TaskChain, depth: number) {
    return (
      <ul className={depth === 0 ? 'space-y-1' : 'space-y-1 mt-1 ms-5 border-s border-surface-200 dark:border-surface-800 ps-3'}>
        {list.map((task) => (
          <li key={task.id}>
            <div className="flex items-center gap-2 group">
              <button
                onClick={() => onToggle(task.id, chain, !task.done)}
                aria-label={task.title}
                className={task.done ? 'text-emerald-500' : 'text-surface-300 dark:text-surface-600'}
              >
                {task.done ? <CheckSquare size={15} /> : <Square size={15} />}
              </button>
              <span className={`text-xs flex-1 truncate ${task.done ? 'line-through text-surface-400' : ''}`}>{task.title}</span>
              <button
                onClick={() => onDelete([...chain, task.id])}
                className="opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 text-surface-400 hover:text-red-500 transition-opacity"
                aria-label={t(lang, 'delete')}
              >
                <Trash2 size={12} />
              </button>
            </div>
            {task.children.length > 0 && renderTasks(task.children, [...chain, task.id], depth + 1)}
            {depth < 2 && (
              <div className="flex items-center gap-1.5 mt-1 ms-6">
                <input
                  value={newTitles[task.id] || ''}
                  onChange={(e) => setNewTitles((s) => ({ ...s, [task.id]: e.target.value }))}
                  placeholder={t(lang, 'addSubtask')}
                  className="flex-1 text-xs bg-transparent border-b border-surface-200 dark:border-surface-800 py-1 outline-hidden focus:border-accent-500/50"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (newTitles[task.id] || '').trim()) {
                      onAdd((newTitles[task.id] || '').trim(), [...chain, task.id]);
                      setNewTitles((s) => ({ ...s, [task.id]: '' }));
                    }
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="bg-surface-100/60 dark:bg-surface-900/60 rounded-xl p-3 space-y-2">
      {project.tasks.length === 0 && <p className="text-[11px] text-surface-400 text-center py-1">{t(lang, 'addTask')}</p>}
      {renderTasks(project.tasks, [], 0)}
      <div className="flex items-center gap-1.5 pt-1">
        <Plus size={13} className="text-accent-500" />
        <input
          value={newTitles[rootKey] || ''}
          onChange={(e) => setNewTitles((s) => ({ ...s, [rootKey]: e.target.value }))}
          placeholder={t(lang, 'addTask')}
          className="flex-1 text-xs bg-transparent border-b border-surface-200 dark:border-surface-800 py-1 outline-hidden focus:border-accent-500/50"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (newTitles[rootKey] || '').trim()) {
              onAdd((newTitles[rootKey] || '').trim(), []);
              setNewTitles((s) => ({ ...s, [rootKey]: '' }));
            }
          }}
        />
      </div>
    </div>
  );
}

function ProjectEditor({
  open,
  project,
  onClose,
  onSave,
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
  onSave: (p: Project) => void;
}) {
  const { data } = useApp();
  const lang = data.language;
  const [form, setForm] = useState(() => blank());

  function blank(): Project {
    const today = new Date().toISOString().slice(0, 10);
    return {
      id: uid('proj'),
      name: '',
      description: '',
      category: '',
      status: 'planning',
      priority: 'medium',
      startDate: today,
      dueDate: '',
      completedAt: null,
      tasks: [],
      notes: '',
      attachmentIds: [],
      folderId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  React.useEffect(() => {
    if (open) {
      setForm(project ? { ...project } : blank());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project]);

  return (
    <Modal open={open} onClose={onClose} title={project ? t(lang, 'edit') : t(lang, 'createProject')}>
      <div className="space-y-3">
        <input
          autoFocus
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder={t(lang, 'projectPlaceholderName')}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
        />
        <textarea
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder={t(lang, 'projectPlaceholderDesc')}
          rows={3}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40 resize-none"
        />
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-xs text-surface-400">{t(lang, 'status')}</span>
            <CustomSelect
              value={form.status}
              onChange={(v) => setForm({ ...form, status: v as ProjectStatus })}
              ariaLabel={t(lang, 'status')}
              options={(Object.keys(STATUS_KEYS) as ProjectStatus[]).map((s) => ({
                value: s,
                label: t(lang, STATUS_KEYS[s]),
              }))}
              className="w-full glass rounded-xl px-3 py-2 text-sm bg-transparent flex items-center justify-between gap-2 cursor-pointer"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-surface-400">{t(lang, 'priority')}</span>
            <CustomSelect
              value={form.priority}
              onChange={(v) => setForm({ ...form, priority: v as ProjectPriority })}
              ariaLabel={t(lang, 'priority')}
              options={(Object.keys(PRIORITY_KEYS) as ProjectPriority[]).map((p) => ({
                value: p,
                label: t(lang, PRIORITY_KEYS[p]),
              }))}
              className="w-full glass rounded-xl px-3 py-2 text-sm bg-transparent flex items-center justify-between gap-2 cursor-pointer"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-surface-400">{t(lang, 'startDate')}</span>
            <DatePickerSheet
              value={form.startDate}
              onChange={(v) => setForm({ ...form, startDate: v })}
              ariaLabel={t(lang, 'startDate')}
              className="w-full glass rounded-xl px-3 py-2 text-sm bg-transparent flex items-center justify-between gap-2 cursor-pointer"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-surface-400">{t(lang, 'dueDate')}</span>
            <DatePickerSheet
              value={form.dueDate}
              onChange={(v) => setForm({ ...form, dueDate: v })}
              ariaLabel={t(lang, 'dueDate')}
              className="w-full glass rounded-xl px-3 py-2 text-sm bg-transparent flex items-center justify-between gap-2 cursor-pointer"
            />
          </label>
          <label className="space-y-1 col-span-2">
            <span className="text-xs text-surface-400">{t(lang, 'category')}</span>
            <input
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
            />
          </label>
          <label className="space-y-1 col-span-2">
            <span className="text-xs text-surface-400">{t(lang, 'notes')}</span>
            <textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              rows={2}
              placeholder={t(lang, 'addNotes')}
              className="w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40 resize-none"
            />
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
            {t(lang, 'cancel')}
          </button>
          <button
            onClick={() => {
              if (!form.name.trim()) return;
              onSave({ ...form, name: form.name.trim(), updatedAt: Date.now() });
            }}
            className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white"
          >
            {project ? t(lang, 'saveChanges') : t(lang, 'saveProject')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
