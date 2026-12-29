import { App, Modal, TFile } from "obsidian";
import {
  DEFAULT_TAB_GROUP_ID,
  HeptabaseModeSettings,
  TabFolder,
  TabGroup,
  TabGroupItem,
  TabItemKind,
} from "./types";

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function getTabItemKindForFile(file: TFile): TabItemKind {
  if (file.extension === "canvas") return "canvas";
  if (file.extension === "md") return "note";
  return "file";
}

export function ensureValidTabGroups(settings: HeptabaseModeSettings): void {
  if (!Array.isArray(settings.tabGroups) || settings.tabGroups.length === 0) {
    settings.tabGroups = [
      {
        id: DEFAULT_TAB_GROUP_ID,
        name: "Default",
        folders: [],
        items: [],
      },
    ];
  }

  for (const group of settings.tabGroups) {
    if (!Array.isArray(group.folders)) group.folders = [];
    if (!Array.isArray(group.items)) group.items = [];
    const folderIds = new Set(group.folders.map((f) => f.id));
    for (const item of group.items) {
      if (item.folderId && !folderIds.has(item.folderId)) {
        item.folderId = null;
      }
    }
  }

  const hasActive = settings.tabGroups.some((g) => g.id === settings.activeTabGroupId);
  if (!hasActive) {
    settings.activeTabGroupId = settings.tabGroups[0].id;
  }
}

export function getActiveTabGroup(settings: HeptabaseModeSettings): TabGroup {
  ensureValidTabGroups(settings);
  return (
    settings.tabGroups.find((g) => g.id === settings.activeTabGroupId) ??
    settings.tabGroups[0]
  );
}

export function upsertFileInGroup(group: TabGroup, file: TFile): {
  item: TabGroupItem;
  added: boolean;
} {
  const existing = group.items.find(
    (item) => item.kind !== "tag" && item.target === file.path
  );
  if (existing) {
    existing.title = file.basename;
    existing.kind = getTabItemKindForFile(file);
    return { item: existing, added: false };
  }

  const created: TabGroupItem = {
    id: createId("tab"),
    kind: getTabItemKindForFile(file),
    target: file.path,
    title: file.basename,
    pinned: false,
    folderId: null,
  };
  group.items.push(created);
  return { item: created, added: true };
}

export function upsertTagInGroup(group: TabGroup, fullTag: string): {
  item: TabGroupItem;
  added: boolean;
} {
  const normalized = fullTag.replace(/^#/, "").trim();
  const existing = group.items.find(
    (item) => item.kind === "tag" && item.target === normalized
  );
  if (existing) {
    return { item: existing, added: false };
  }

  const created: TabGroupItem = {
    id: createId("tab"),
    kind: "tag",
    target: normalized,
    title: normalized,
    pinned: false,
    folderId: null,
  };
  group.items.push(created);
  return { item: created, added: true };
}

export function renameFileAcrossTabGroups(
  settings: HeptabaseModeSettings,
  oldPath: string,
  file: TFile
): boolean {
  let changed = false;
  for (const group of settings.tabGroups) {
    for (const item of group.items) {
      if (item.kind !== "tag" && item.target === oldPath) {
        item.target = file.path;
        item.title = file.basename;
        item.kind = getTabItemKindForFile(file);
        changed = true;
      }
    }
  }
  return changed;
}

export function removeFileAcrossTabGroups(
  settings: HeptabaseModeSettings,
  path: string
): boolean {
  let changed = false;
  for (const group of settings.tabGroups) {
    const before = group.items.length;
    group.items = group.items.filter((item) => item.kind === "tag" || item.target !== path);
    if (group.items.length !== before) {
      changed = true;
    }
  }
  return changed;
}

export function reorderArrayById<T extends { id: string }>(
  list: T[],
  sourceId: string,
  targetId: string,
  placeAfter: boolean
): boolean {
  if (sourceId === targetId) return false;
  const fromIdx = list.findIndex((x) => x.id === sourceId);
  const toIdx = list.findIndex((x) => x.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return false;

  const [moved] = list.splice(fromIdx, 1);
  const nextTargetIdx = list.findIndex((x) => x.id === targetId);
  const insertIdx = placeAfter ? nextTargetIdx + 1 : nextTargetIdx;
  list.splice(insertIdx, 0, moved);
  return true;
}

export function createTabGroup(name: string): TabGroup {
  return {
    id: createId("group"),
    name: name.trim() || "Untitled",
    folders: [],
    items: [],
  };
}

export function createTabFolder(name: string): TabFolder {
  return {
    id: createId("folder"),
    name: name.trim() || "Untitled folder",
    collapsed: false,
  };
}

export class TextPromptModal extends Modal {
  private titleText: string;
  private placeholder: string;
  private initialValue: string;
  private submitLabel: string;
  private onSubmit: (value: string) => void;

  constructor(
    app: App,
    options: {
      title: string;
      placeholder?: string;
      initialValue?: string;
      submitLabel?: string;
      onSubmit: (value: string) => void;
    }
  ) {
    super(app);
    this.titleText = options.title;
    this.placeholder = options.placeholder ?? "";
    this.initialValue = options.initialValue ?? "";
    this.submitLabel = options.submitLabel ?? "Save";
    this.onSubmit = options.onSubmit;
  }

  onOpen(): void {
    const { modalEl, contentEl } = this;
    modalEl.addClass("hm-prompt-modal");
    contentEl.empty();

    const bodyEl = contentEl.createDiv({ cls: "hm-prompt-body" });
    bodyEl.createDiv({ cls: "hm-prompt-title", text: this.titleText });

    const inputEl = bodyEl.createEl("input", {
      cls: "hm-prompt-input",
      attr: {
        type: "text",
        placeholder: this.placeholder,
        value: this.initialValue,
      },
    });
    inputEl.value = this.initialValue;

    const footerEl = contentEl.createDiv({ cls: "hm-prompt-footer" });

    const cancelBtn = footerEl.createEl("button", {
      cls: "hm-prompt-btn hm-prompt-btn-cancel",
      text: "Cancel",
      attr: { type: "button" },
    });
    cancelBtn.addEventListener("click", () => this.close());

    const submitBtn = footerEl.createEl("button", {
      cls: "hm-prompt-btn hm-prompt-btn-submit",
      text: this.submitLabel,
      attr: { type: "button" },
    });

    const syncSubmitState = () => {
      const hasValue = inputEl.value.trim().length > 0;
      submitBtn.disabled = !hasValue;
      submitBtn.toggleClass("is-ready", hasValue);
    };

    const commit = () => {
      const trimmed = inputEl.value.trim();
      if (!trimmed) return;
      this.close();
      this.onSubmit(trimmed);
    };

    inputEl.addEventListener("input", syncSubmitState);
    inputEl.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter") {
        evt.preventDefault();
        commit();
      } else if (evt.key === "Escape") {
        evt.preventDefault();
        this.close();
      }
    });
    submitBtn.addEventListener("click", commit);

    syncSubmitState();

    window.setTimeout(() => {
      inputEl.focus();
      inputEl.select();
    }, 10);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
