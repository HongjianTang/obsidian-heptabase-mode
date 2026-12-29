import { App, TFile } from "obsidian";

export const JOURNAL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface DailyNotesConfig {
  folder?: string;
  template?: string;
}

export function getDailyNotesConfig(app: App): DailyNotesConfig {
  const internal = (app as unknown as {
    internalPlugins?: {
      plugins?: Record<string, { instance?: { options?: DailyNotesConfig } }>;
    };
  }).internalPlugins?.plugins?.["daily-notes"]?.instance?.options;
  return internal ?? {};
}

export function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseDateString(dateStr: string): Date | null {
  const match = JOURNAL_DATE_REGEX.exec(dateStr);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function getWeekdayShort(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "short" });
}

export const DEFAULT_JOURNAL_FOLDER = "Journals/Day";

export function normalizeJournalFolder(folder?: string): string {
  const cleaned = (folder ?? "").trim().replace(/^\/+|\/+$/g, "");
  return cleaned || DEFAULT_JOURNAL_FOLDER;
}

export function isInJournalFolder(filePath: string, folder?: string): boolean {
  const prefix = `${normalizeJournalFolder(folder)}/`;
  return filePath.startsWith(prefix);
}

/** Returns start of the week containing `date`. `weekStartDay`: 1 = Monday, 0 = Sunday. */
export function getWeekStart(date: Date, weekStartDay: 1 | 0 = 1): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 = Sun, 1 = Mon, ...
  const diff = weekStartDay === 0 ? -day : day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function getWeekDays(weekStart: Date): Date[] {
  const days: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate());
    d.setDate(d.getDate() + i);
    days.push(d);
  }
  return days;
}

export function getJournalFiles(app: App, journalFolder?: string): TFile[] {
  return app.vault
    .getMarkdownFiles()
    .filter(
      (f) => isInJournalFolder(f.path, journalFolder) && JOURNAL_DATE_REGEX.test(f.basename)
    )
    .sort((a, b) => b.basename.localeCompare(a.basename));
}

export function findJournalFile(app: App, date: Date, journalFolder?: string): TFile | undefined {
  const dateStr = formatDate(date);
  return app.vault
    .getMarkdownFiles()
    .find((f) => f.basename === dateStr && isInJournalFolder(f.path, journalFolder));
}

export function getJournalPathForDate(app: App, date: Date, journalFolder?: string): string {
  const dateStr = formatDate(date);
  const year = String(date.getFullYear());
  const customFolder = journalFolder?.trim().replace(/^\/+|\/+$/g, "");
  if (customFolder) {
    if (/\d{4}$/.test(customFolder)) {
      return `${customFolder.slice(0, -4)}${year}/${dateStr}.md`;
    }
    return `${customFolder}/${year}/${dateStr}.md`;
  }
  const config = getDailyNotesConfig(app);
  if (config.folder) {
    const normalized = config.folder.replace(/\/+$/, "");
    if (/\d{4}$/.test(normalized)) {
      return `${normalized.slice(0, -4)}${year}/${dateStr}.md`;
    }
    return `${normalized}/${dateStr}.md`;
  }
  return `${DEFAULT_JOURNAL_FOLDER}/${year}/${dateStr}.md`;
}

export async function readDailyTemplate(
  app: App,
  dateStr: string,
  customTemplate?: string
): Promise<string | null> {
  const config = getDailyNotesConfig(app);
  const rawTemplate = customTemplate?.trim() || config.template;
  if (!rawTemplate) return null;
  const templatePath = rawTemplate.endsWith(".md")
    ? rawTemplate
    : `${rawTemplate}.md`;
  const templateFile = app.vault.getAbstractFileByPath(templatePath);
  if (!(templateFile instanceof TFile)) return null;
  const raw = await app.vault.cachedRead(templateFile);
  return raw.replace(/\{\{date\}\}/g, dateStr);
}

export async function ensureJournalFile(
  app: App,
  date: Date,
  initialContent?: string,
  options?: { journalFolder?: string; journalTemplate?: string }
): Promise<TFile> {
  const existing = findJournalFile(app, date, options?.journalFolder);
  if (existing) return existing;

  const dateStr = formatDate(date);
  const path = getJournalPathForDate(app, date, options?.journalFolder);
  const folder = path.split("/").slice(0, -1).join("/");
  if (folder && !app.vault.getAbstractFileByPath(folder)) {
    await app.vault.createFolder(folder);
  }

  let content = initialContent;
  if (content === undefined) {
    content = (await readDailyTemplate(app, dateStr, options?.journalTemplate)) ?? "";
  }
  return await app.vault.create(path, content);
}
