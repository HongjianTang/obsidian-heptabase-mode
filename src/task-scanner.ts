import { App, TFile } from "obsidian";
import { TaskItem } from "./types";

export const TASK_LINE_REGEX = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.+)$/;

function fileMayHaveTasks(app: App, file: TFile): boolean {
  const cache = app.metadataCache.getFileCache(file);
  if (!cache) return true;
  if (!cache.listItems || cache.listItems.length === 0) return false;
  return cache.listItems.some((item) => item.task !== undefined);
}

export async function scanTasksInFile(
  app: App,
  file: TFile
): Promise<TaskItem[]> {
  if (!fileMayHaveTasks(app, file)) return [];

  const content = await app.vault.cachedRead(file);
  if (
    !content.includes("- [") &&
    !content.includes("* [") &&
    !content.includes("+ [")
  ) {
    return [];
  }

  const lines = content.split(/\r?\n/);
  const items: TaskItem[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = TASK_LINE_REGEX.exec(lines[i]);
    if (!match) continue;
    items.push({
      path: file.path,
      basename: file.basename,
      line: i,
      rawLine: lines[i],
      text: match[4].trim(),
      completed: match[2].toLowerCase() === "x",
    });
  }
  return items;
}

export async function scanAllTasksByFile(
  app: App
): Promise<Map<string, TaskItem[]>> {
  const byFile = new Map<string, TaskItem[]>();
  const files = app.vault.getMarkdownFiles();
  for (const file of files) {
    const items = await scanTasksInFile(app, file);
    if (items.length > 0) {
      byFile.set(file.path, items);
    }
  }
  return byFile;
}

export async function countOpenTasksInVault(app: App): Promise<number> {
  const byFile = await scanAllTasksByFile(app);
  let count = 0;
  for (const items of byFile.values()) {
    for (const item of items) {
      if (!item.completed) count++;
    }
  }
  return count;
}
