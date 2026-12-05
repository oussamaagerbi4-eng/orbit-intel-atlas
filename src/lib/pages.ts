export type PageId =
  | "dashboard"
  | "workspace"
  | "presentations"
  | "reports"
  | "projects"
  | "geo"
  | "settings";

export const PAGE_PATHS = {
  dashboard: "/",
  workspace: "/workspace",
  presentations: "/presentations",
  reports: "/reports",
  projects: "/projects",
  geo: "/geo",
  settings: "/settings",
} as const satisfies Record<PageId, string>;

export function pageFromPath(pathname: string): PageId {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const found = (Object.keys(PAGE_PATHS) as PageId[]).find((id) => PAGE_PATHS[id] === clean);
  return found ?? "dashboard";
}
