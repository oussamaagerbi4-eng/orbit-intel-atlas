import { getData, putData } from './fileStore';

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  scope: 'workspace' | 'presentation' | 'report' | 'project';
  createdAt: number;
}

export interface ActivityEntry {
  id: string;
  kind: 'import' | 'create' | 'update' | 'delete' | 'move' | 'rename' | 'archive';
  title: string;
  detail: string;
  at: number;
}

export interface ProjectTask {
  id: string;
  title: string;
  done: boolean;
  children: ProjectTask[];
}

export type ProjectStatus = 'planning' | 'active' | 'on-hold' | 'completed' | 'archived';
export type ProjectPriority = 'low' | 'medium' | 'high' | 'critical';

export interface ProjectAttachment {
  fileId: string;
  name: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  category: string;
  status: ProjectStatus;
  priority: ProjectPriority;
  startDate: string;
  dueDate: string;
  completedAt: string | null;
  tasks: ProjectTask[];
  notes: string;
  attachmentIds: string[];
  folderId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface MapBookmark {
  id: string;
  name: string;
  lat: number;
  lng: number;
  zoom: number;
  note: string;
  createdAt: number;
}

export interface AppData {
  folders: Folder[];
  activity: ActivityEntry[];
  projects: Project[];
  bookmarks: MapBookmark[];
  language: 'ar' | 'fr';
  theme: 'dark' | 'light';
}

const APP_KEY = 'appData';

const DEFAULT_DATA: AppData = {
  folders: [],
  activity: [],
  projects: [],
  bookmarks: [],
  language: 'ar',
  theme: 'dark',
};

export async function loadAppData(): Promise<AppData> {
  const stored = await getData<Partial<AppData>>(APP_KEY);
  return { ...DEFAULT_DATA, ...stored };
}

export async function saveAppData(data: AppData): Promise<void> {
  await putData(APP_KEY, data);
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function pushActivity(
  data: AppData,
  kind: ActivityEntry['kind'],
  title: string,
  detail: string
): Promise<AppData> {
  const entry: ActivityEntry = { id: uid('act'), kind, title, detail, at: Date.now() };
  return { ...data, activity: [entry, ...data.activity].slice(0, 100) };
}
