// File naming: {created YYMMDD}_{process_name}_v{n}_LM{modified YYMMDD}.{ext}
export const FILE_RE = /^(\d{6})_(.+)_v(\d+)_LM(\d{6})\.(png|xml|bpmn|svg)$/i;

export type NameMeta = { created: string; slug: string; version: number };

export function todayYYMMDD(now = new Date()): string {
  const s = now.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }); // YYYY-MM-DD
  return s.slice(2, 4) + s.slice(5, 7) + s.slice(8, 10);
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Meta from an imported file name; non-conforming names start a fresh v1 series. */
export function metaFromFileName(fileName: string, processName: string | null): NameMeta {
  const m = FILE_RE.exec(fileName);
  if (m) return { created: m[1], slug: m[2], version: Number(m[3]) };
  const base = fileName.replace(/\.[^.]+$/, "");
  return { created: todayYYMMDD(), slug: slugify(processName || base) || "untitled", version: 1 };
}

export function exportName(meta: NameMeta, dirty: boolean, ext: string, now = new Date()): { name: string; version: number } {
  const version = meta.version + (dirty ? 1 : 0);
  return { name: `${meta.created}_${meta.slug}_v${version}_LM${todayYYMMDD(now)}.${ext}`, version };
}
