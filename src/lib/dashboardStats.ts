export type FileCategory =
  "presentations" | "documents" | "spreadsheets" | "images" | "archives" | "other";

export const FILE_CATEGORY_ORDER: FileCategory[] = [
  "presentations",
  "documents",
  "spreadsheets",
  "images",
  "archives",
  "other",
];

export function fileCategory(name: string): FileCategory {
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (["ppt", "pptx", "pps", "ppsx"].includes(ext)) return "presentations";
  if (["doc", "docx", "pdf", "txt", "odt", "rtf"].includes(ext)) return "documents";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "spreadsheets";
  if (["png", "jpg", "jpeg", "webp", "svg", "gif"].includes(ext)) return "images";
  if (["zip", "rar", "7z", "kmz"].includes(ext)) return "archives";
  return "other";
}

export function countByCategory(files: Array<{ name: string }>): Record<FileCategory, number> {
  const out: Record<FileCategory, number> = {
    presentations: 0,
    documents: 0,
    spreadsheets: 0,
    images: 0,
    archives: 0,
    other: 0,
  };
  for (const f of files) out[fileCategory(f.name)] += 1;
  return out;
}

export interface DayBucket {
  /** Local midnight timestamp of the day. */
  day: number;
  count: number;
}

/** Counts events per local day for the last `days` days, oldest first, ending today. */
export function activityByDay(
  events: Array<{ at: number }>,
  days = 7,
  now: number = Date.now(),
): DayBucket[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const buckets: DayBucket[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(start);
    d.setDate(d.getDate() - i);
    buckets.push({ day: d.getTime(), count: 0 });
  }
  for (const e of events) {
    const d = new Date(e.at);
    d.setHours(0, 0, 0, 0);
    const bucket = buckets.find((b) => b.day === d.getTime());
    if (bucket) bucket.count += 1;
  }
  return buckets;
}
