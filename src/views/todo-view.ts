import { App, Component, Menu, Notice, TFile, setIcon } from "obsidian";
import {
  DEFAULT_SETTINGS,
  HeptabaseModeSettings,
  TaskItem,
  TodoFilter,
  TodoGroupBy,
} from "../types";

import {
  TASK_LINE_REGEX,
  scanAllTasksByFile,
  scanTasksInFile,
} from "../task-scanner";

const GROUP_LABELS: Record<TodoGroupBy, string> = {
  note: "Note",
  folder: "Folder",
  status: "Status",
  none: "None",
};

export class HeptabaseModeTodoView extends Component {
  private app: App;
  private containerEl: HTMLElement;
  private getSettings: () => HeptabaseModeSettings;
  private filter: TodoFilter;
  private groupBy: TodoGroupBy;
  private collapsedGroups = new Set<string>();
  private query = "";
  private tasksByFile = new Map<string, TaskItem[]>();
  private tasks: TaskItem[] = [];
  private loaded = false;
  private listEl!: HTMLElement;
  private groupPillEl: HTMLButtonElement | null = null;
  private collapseAllBtnEl: HTMLButtonElement | null = null;
  private refreshTimer: number | null = null;
  private dirtyPaths = new Set<string>();
  private onOpenCountChange?: (count: number) => void;

  constructor(
    app: App,
    containerEl: HTMLElement,
    onOpenCountChange?: (count: number) => void,
    getSettings: () => HeptabaseModeSettings = () => DEFAULT_SETTINGS
  ) {
    super();
    this.app = app;
    this.containerEl = containerEl;
    this.onOpenCountChange = onOpenCountChange;
    this.getSettings = getSettings;
    const settings = this.getSettings();
    this.filter = settings.todoDefaultFilter;
    this.groupBy = settings.todoDefaultGroupBy;
  }

  async open(): Promise<void> {
    const root = this.containerEl;
    root.empty();
    root.addClass("hm-cl-root", "hm-tv-root");

    // Top search row (matches Card Library)
    const topBar = root.createDiv({ cls: "hm-cl-topbar" });
    const searchWrap = topBar.createDiv({ cls: "hm-cl-search-wrap" });
    const searchIcon = searchWrap.createSpan({ cls: "hm-cl-search-icon" });
    setIcon(searchIcon, "search");
    const searchInput = searchWrap.createEl("input", {
      cls: "hm-cl-search-input",
      attr: { type: "text", placeholder: "Search tasks or notes..." },
    });
    searchInput.value = this.query;
    searchInput.addEventListener("input", () => {
      this.query = searchInput.value;
      this.renderList();
    });

    // Second row: filters & actions (matches Card Library)
    const filterBar = root.createDiv({ cls: "hm-cl-filterbar" });
    const filterLeft = filterBar.createDiv({ cls: "hm-cl-filter-group" });
    const pillButtons = new Map<TodoFilter, HTMLButtonElement>();
    for (const [value, label, icon] of [
      ["open", "Open", "circle"],
      ["done", "Done", "check-circle-2"],
      ["all", "All", "layers"],
    ] as [TodoFilter, string, string][]) {
      const btn = filterLeft.createEl("button", {
        cls: `hm-cl-pill${this.filter === value ? " is-active" : ""}`,
        attr: { type: "button" },
      });
      const iconEl = btn.createSpan({ cls: "hm-cl-pill-icon" });
      setIcon(iconEl, icon);
      btn.createSpan({ cls: "hm-cl-pill-label", text: label });
      btn.addEventListener("click", () => {
        this.filter = value;
        for (const [k, b] of pillButtons.entries()) {
          b.toggleClass("is-active", k === this.filter);
        }
        this.renderList();
      });
      pillButtons.set(value, btn);
    }

    filterLeft.createDiv({ cls: "hm-cl-divider" });

    this.groupPillEl = filterLeft.createEl("button", {
      cls: "hm-cl-pill",
      attr: { type: "button", title: "Group tasks by" },
    });
    const groupIcon = this.groupPillEl.createSpan({ cls: "hm-cl-pill-icon" });
    setIcon(groupIcon, "folder-tree");
    this.groupPillEl.createSpan({
      cls: "hm-cl-pill-label",
      text: `Group: ${GROUP_LABELS[this.groupBy]}`,
    });
    const groupChevron = this.groupPillEl.createSpan({ cls: "hm-cl-pill-chevron" });
    setIcon(groupChevron, "chevron-down");
    this.groupPillEl.addEventListener("click", (evt) => this.showGroupMenu(evt));

    this.collapseAllBtnEl = filterLeft.createEl("button", {
      cls: "hm-cl-new-filter-btn",
      attr: { type: "button", title: "Collapse all groups" },
    });
    const collapseIcon = this.collapseAllBtnEl.createSpan({ cls: "hm-cl-pill-icon" });
    setIcon(collapseIcon, "chevrons-down-up");
    this.collapseAllBtnEl.createSpan({ text: "Collapse all" });
    this.collapseAllBtnEl.addEventListener("click", () => {
      const groupKeys = this.getCurrentGroupKeys();
      const anyExpanded = groupKeys.some((k) => !this.collapsedGroups.has(k));
      if (anyExpanded) {
        for (const k of groupKeys) this.collapsedGroups.add(k);
      } else {
        this.collapsedGroups.clear();
      }
      this.renderList();
    });

    const refreshBtn = filterLeft.createEl("button", {
      cls: "hm-cl-new-filter-btn",
      attr: { type: "button", title: "Refresh tasks" },
    });
    const refreshIcon = refreshBtn.createSpan({ cls: "hm-cl-pill-icon" });
    setIcon(refreshIcon, "refresh-cw");
    refreshBtn.createSpan({ text: "Refresh" });
    refreshBtn.addEventListener("click", () => {
      this.loaded = false;
      void this.reloadAndRender();
    });

    const scroll = root.createDiv({ cls: "hm-tv-scroll" });
    const doc = scroll.createDiv({ cls: "hm-tv-doc" });
    this.listEl = doc.createDiv({ cls: "hm-tv-groups" });

    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.scheduleFileRefresh(file.path);
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (this.tasksByFile.delete(file.path)) {
          this.rebuildTaskList();
          this.updateCounts();
          this.renderList();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof TFile && file.extension === "md") {
          this.tasksByFile.delete(oldPath);
          this.scheduleFileRefresh(file.path);
        } else if (this.tasksByFile.delete(oldPath)) {
          this.rebuildTaskList();
          this.updateCounts();
          this.renderList();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.scheduleFileRefresh(file.path);
        }
      })
    );

    await this.reloadAndRender();
  }

  async close(): Promise<void> {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.dirtyPaths.clear();
  }

  private scheduleFileRefresh(path: string): void {
    this.dirtyPaths.add(path);
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      void this.flushPendingRefreshes();
    }, 350);
  }

  private async flushPendingRefreshes(): Promise<void> {
    if (!this.loaded) {
      this.dirtyPaths.clear();
      await this.reloadAndRender();
      return;
    }

    const paths = Array.from(this.dirtyPaths);
    this.dirtyPaths.clear();
    if (paths.length === 0) return;

    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile && file.extension === "md") {
        const items = await scanTasksInFile(this.app, file);
        if (items.length > 0) {
          this.tasksByFile.set(path, items);
        } else {
          this.tasksByFile.delete(path);
        }
      } else {
        this.tasksByFile.delete(path);
      }
    }

    this.rebuildTaskList();
    this.updateCounts();
    this.renderList();
  }

  private rebuildTaskList(): void {
    const collected: TaskItem[] = [];
    for (const items of this.tasksByFile.values()) {
      for (const item of items) {
        collected.push(item);
      }
    }
    this.tasks = collected;
  }

  private async reloadAndRender(): Promise<void> {
    await this.loadTasks();
    this.updateCounts();
    this.renderList();
  }

  private async loadTasks(): Promise<void> {
    if (this.loaded) return;
    this.tasksByFile = await scanAllTasksByFile(this.app);
    this.rebuildTaskList();
    this.loaded = true;
  }

  private updateCounts(): void {
    const openCount = this.tasks.filter((t) => !t.completed).length;
    this.onOpenCountChange?.(openCount);
  }

  private async toggleTask(task: TaskItem): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) {
      new Notice("Source note not found.");
      return;
    }

    await this.app.vault.process(file, (content) => {
      const lines = content.split(/\r?\n/);
      const target = lines[task.line];
      if (!target) return content;
      const match = TASK_LINE_REGEX.exec(target);
      if (!match) return content;
      const nextMark = task.completed ? " " : "x";
      lines[task.line] = `${match[1]}${nextMark}${match[3]}${match[4]}`;
      return lines.join("\n");
    });

    task.completed = !task.completed;
    this.updateCounts();
    this.renderList();
  }

  private showGroupMenu(evt: MouseEvent): void {
    const menu = new Menu();
    for (const key of ["note", "folder", "status", "none"] as TodoGroupBy[]) {
      menu.addItem((item) =>
        item
          .setTitle(GROUP_LABELS[key])
          .setChecked(this.groupBy === key)
          .onClick(() => {
            if (this.groupBy === key) return;
            this.groupBy = key;
            this.collapsedGroups.clear();
            const labelEl = this.groupPillEl?.querySelector(".hm-cl-pill-label");
            if (labelEl) labelEl.textContent = `Group: ${GROUP_LABELS[this.groupBy]}`;
            this.renderList();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private getFilteredTasks(): TaskItem[] {
    const q = this.query.trim().toLowerCase();
    return this.tasks.filter((task) => {
      if (this.filter === "open" && task.completed) return false;
      if (this.filter === "done" && !task.completed) return false;
      if (q) {
        return (
          task.text.toLowerCase().includes(q) ||
          task.basename.toLowerCase().includes(q) ||
          task.path.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }

  private getGroupKey(task: TaskItem): string {
    switch (this.groupBy) {
      case "folder": {
        const idx = task.path.lastIndexOf("/");
        return idx > 0 ? task.path.slice(0, idx) : "/";
      }
      case "status":
        return task.completed ? "done" : "open";
      case "none":
        return "__all__";
      case "note":
      default:
        return task.path;
    }
  }

  private getCurrentGroupKeys(): string[] {
    const keys = new Set<string>();
    for (const task of this.getFilteredTasks()) {
      keys.add(this.getGroupKey(task));
    }
    return Array.from(keys);
  }

  private renderList(): void {
    if (!this.listEl) return;
    this.listEl.empty();

    const filtered = this.getFilteredTasks();

    if (this.collapseAllBtnEl) {
      this.collapseAllBtnEl.toggleClass("is-hidden", this.groupBy === "none");
      const groupKeys = this.getCurrentGroupKeys();
      const anyExpanded = groupKeys.some((k) => !this.collapsedGroups.has(k));
      const labelSpan = this.collapseAllBtnEl.querySelector("span:last-child");
      if (labelSpan) labelSpan.textContent = anyExpanded ? "Collapse all" : "Expand all";
    }

    if (filtered.length === 0) {
      this.listEl.createDiv({ cls: "hm-mv-empty", text: "No matching tasks." });
      return;
    }

    // Flat ungrouped list
    if (this.groupBy === "none") {
      const rowsEl = this.listEl.createDiv({ cls: "hm-tv-rows is-flat" });
      for (const task of filtered) {
        this.renderTaskRow(rowsEl, task, true);
      }
      return;
    }

    // Grouped list
    const groups = new Map<string, TaskItem[]>();
    for (const task of filtered) {
      const key = this.getGroupKey(task);
      const list = groups.get(key);
      if (list) {
        list.push(task);
      } else {
        groups.set(key, [task]);
      }
    }

    for (const [key, items] of groups.entries()) {
      const isCollapsed = this.collapsedGroups.has(key);
      const groupEl = this.listEl.createDiv({
        cls: `hm-tv-group${isCollapsed ? " is-collapsed" : ""}`,
      });

      const headerRow = groupEl.createDiv({ cls: "hm-tv-group-header-row" });

      const toggleBtn = headerRow.createEl("button", {
        cls: `hm-tv-group-toggle${isCollapsed ? "" : " is-expanded"}`,
        attr: {
          type: "button",
          "aria-label": isCollapsed ? "Expand group" : "Collapse group",
          "aria-expanded": isCollapsed ? "false" : "true",
        },
      });
      setIcon(toggleBtn, "chevron-right");
      toggleBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        if (this.collapsedGroups.has(key)) {
          this.collapsedGroups.delete(key);
        } else {
          this.collapsedGroups.add(key);
        }
        this.renderList();
      });

      const title =
        this.groupBy === "note"
          ? items[0].basename
          : this.groupBy === "folder"
          ? key === "/"
            ? "Root"
            : key
          : key === "done"
          ? "Completed"
          : "Open";

      const iconName =
        this.groupBy === "note"
          ? "file-text"
          : this.groupBy === "folder"
          ? "folder"
          : key === "done"
          ? "check-circle-2"
          : "circle";

      const groupHeader = headerRow.createEl("button", {
        cls: "hm-tv-group-header",
        attr: { type: "button", title: key },
      });
      const iconEl = groupHeader.createSpan({ cls: "hm-tv-group-icon" });
      setIcon(iconEl, iconName);
      groupHeader.createSpan({ cls: "hm-tv-group-title", text: title });
      groupHeader.createSpan({ cls: "hm-tv-group-count", text: String(items.length) });
      groupHeader.addEventListener("click", () => {
        if (this.groupBy === "note") {
          const file = this.app.vault.getAbstractFileByPath(key);
          if (file instanceof TFile) {
            void this.openFile(file, items[0].line);
          }
        } else {
          if (this.collapsedGroups.has(key)) {
            this.collapsedGroups.delete(key);
          } else {
            this.collapsedGroups.add(key);
          }
          this.renderList();
        }
      });

      if (isCollapsed) continue;

      const rowsEl = groupEl.createDiv({ cls: "hm-tv-rows" });
      for (const task of items) {
        this.renderTaskRow(rowsEl, task, this.groupBy !== "note");
      }
    }
  }

  private renderTaskRow(
    parent: HTMLElement,
    task: TaskItem,
    showSource: boolean
  ): void {
    const row = parent.createDiv({
      cls: `hm-tv-row${task.completed ? " is-done" : ""}`,
    });

    const checkbox = row.createEl("input", {
      cls: "hm-tv-checkbox",
      attr: { type: "checkbox" },
    });
    checkbox.checked = task.completed;
    checkbox.addEventListener("change", () => void this.toggleTask(task));

    const textBtn = row.createEl("button", {
      cls: "hm-tv-text-btn",
      text: task.text,
      attr: { type: "button", title: `${task.path} · line ${task.line + 1}` },
    });
    textBtn.addEventListener("click", () => {
      const file = this.app.vault.getAbstractFileByPath(task.path);
      if (file instanceof TFile) {
        void this.openFile(file, task.line);
      }
    });

    if (showSource) {
      const srcBtn = row.createEl("button", {
        cls: "hm-tv-source-pill",
        text: task.basename,
        attr: { type: "button", title: task.path },
      });
      srcBtn.addEventListener("click", () => {
        const file = this.app.vault.getAbstractFileByPath(task.path);
        if (file instanceof TFile) {
          void this.openFile(file, task.line);
        }
      });
    }
  }

  private async openFile(file: TFile, line?: number): Promise<void> {
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file);
    if (line !== undefined) {
      leaf.setEphemeralState({ line });
    }
  }
}
