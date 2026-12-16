export type PageId =
  | "dashboard"
  | "files"
  | "workspace"
  | "presentations"
  | "reports"
  | "projects"
  | "geo"
  | "geo3d"
  | "weather"
  | "settings"
  | "history";

export const PAGE_PATHS = {
  dashboard: "/",
  files: "/files",
  workspace: "/workspace",
  presentations: "/presentations",
  reports: "/reports",
  projects: "/projects",
  geo: "/geo",
  geo3d: "/geo3d",
  weather: "/weather",
  settings: "/settings",
  history: "/history",
} as const satisfies Record<PageId, string>;

export function pageFromPath(pathname: string): PageId {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const found = (Object.keys(PAGE_PATHS) as PageId[]).find((id) => PAGE_PATHS[id] === clean);
  return found ?? "dashboard";
}
