import {
  App,
  Component,
  FuzzySuggestModal,
  ItemView,
  MarkdownRenderer,
  TFile,
  ViewStateResult,
  WorkspaceLeaf,
  setIcon,
} from "obsidian";
import {
  DEFAULT_SETTINGS,
  HeptabaseModeSettings,
  VIEW_TYPE_HEPTABASE_MODE_RIGHT,
} from "../types";

export interface RightNoteEntry {
  path: string;
  expanded: boolean;
  mode: "preview" | "edit";
}

interface RightViewState {
  entries?: RightNoteEntry[];
}

class NotePickerModal extends FuzzySuggestModal<TFile> {
  private onChoose: (file: TFile) => void;

  constructor(app: App, onChoose: (file: TFile) => void) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder("Open a note in right sidebar...");
  }

  getItems(): TFile[] {
    return this.app.vault
      .getMarkdownFiles()
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
  }

  getItemText(file: TFile): string {
    return file.path.replace(/\.md$/i, "");
  }

  onChooseItem(file: TFile): void {
    this.onChoose(file);
  }
}

export class HeptabaseModeRightView extends ItemView {
  private getSettings: () => HeptabaseModeSettings;
  private entries: RightNoteEntry[] = [];
  private stackEl!: HTMLElement;
  private countEl: HTMLElement | null = null;
  private clearBtnEl: HTMLButtonElement | null = null;
  private collapseBtnEl: HTMLButtonElement | null = null;
  private previewComponent = new Component();
  private saveTimers = new Map<string, number>();
  private renderToken = 0;

  constructor(
    leaf: WorkspaceLeaf,
    getSettings: () => HeptabaseModeSettings = () => DEFAULT_SETTINGS
  ) {
    super(leaf);
    this.getSettings = getSettings;
  }

  getViewType(): string {
    return VIEW_TYPE_HEPTABASE_MODE_RIGHT;
  }

  getDisplayText(): string {
    return "Notes";
  }

  getIcon(): string {
    return "panel-right";
  }

  getState(): Record<string, unknown> {
    return {
      entries: this.entries.map((entry) => ({
        path: entry.path,
        expanded: entry.expanded,
        mode: entry.mode,
      })),
    };
  }

  async setState(state: RightViewState, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    if (Array.isArray(state?.entries)) {
      this.entries = state.entries
        .filter(
          (item): item is RightNoteEntry =>
            !!item && typeof item.path === "string" && item.path.length > 0
        )
        .map((item) => ({
          path: item.path,
          expanded: item.expanded !== false,
          mode: item.mode === "edit" ? "edit" : "preview",
        }));
      if (this.stackEl) {
        await this.renderAll();
      }
    }
  }

  async onOpen(): Promise<void> {
    this.previewComponent.load();

    const root = this.containerEl.children[1] as HTMLElement;
    root.empty();
    root.addClass("hm-right-root");

    // Compact top toolbar
    const toolbar = root.createDiv({ cls: "hm-right-toolbar" });
    const titleWrap = toolbar.createDiv({ cls: "hm-right-title-wrap" });
    titleWrap.createSpan({ cls: "hm-right-title", text: "Notes" });
    this.countEl = titleWrap.createSpan({ cls: "hm-right-count", text: "0" });

    const actions = toolbar.createDiv({ cls: "hm-right-actions" });

    const addBtn = actions.createEl("button", {
      cls: "hm-right-icon-btn",
      attr: { type: "button", "aria-label": "Add note", title: "Add note" },
    });
    setIcon(addBtn, "plus");
    addBtn.addEventListener("click", () => this.openNotePicker());

    const activeBtn = actions.createEl("button", {
      cls: "hm-right-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Add active note",
        title: "Add active note",
      },
    });
    setIcon(activeBtn, "file-plus");
    activeBtn.addEventListener("click", () => {
      const file = this.app.workspace.getActiveFile();
      if (file instanceof TFile && file.extension === "md") {
        void this.openNote(file);
      } else {
        this.openNotePicker();
      }
    });

    this.collapseBtnEl = actions.createEl("button", {
      cls: "hm-right-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Collapse all",
        title: "Collapse all",
      },
    });
    setIcon(this.collapseBtnEl, "chevrons-down-up");
    this.collapseBtnEl.addEventListener("click", () => {
      const anyExpanded = this.entries.some((e) => e.expanded);
      for (const entry of this.entries) {
        entry.expanded = !anyExpanded;
      }
      this.persistState();
      void this.renderAll();
    });

    this.clearBtnEl = actions.createEl("button", {
      cls: "hm-right-icon-btn",
      attr: { type: "button", "aria-label": "Clear all", title: "Clear all" },
    });
    setIcon(this.clearBtnEl, "trash-2");
    this.clearBtnEl.addEventListener("click", () => {
      void this.clearAll();
    });

    this.stackEl = root.createDiv({ cls: "hm-right-stack" });

    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        const entry = this.entries.find((e) => e.path === file.path);
        if (!entry || !entry.expanded || entry.mode !== "preview") return;
        const bodyEl = this.stackEl.querySelector(
          `[data-note-path="${CSS.escape(file.path)}"] .hm-right-card-body`
        ) as HTMLElement | null;
        if (bodyEl) {
          void this.renderNotePreview(file, bodyEl, this.renderToken);
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFile)) return;
        let changed = false;
        for (const entry of this.entries) {
          if (entry.path === oldPath) {
            entry.path = file.path;
            changed = true;
          }
        }
        if (changed) {
          this.persistState();
          void this.renderAll();
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        const before = this.entries.length;
        this.entries = this.entries.filter((e) => e.path !== file.path);
        if (this.entries.length !== before) {
          this.persistState();
          void this.renderAll();
        }
      })
    );

    await this.renderAll();
  }

  async onClose(): Promise<void> {
    for (const timer of this.saveTimers.values()) {
      window.clearTimeout(timer);
    }
    this.saveTimers.clear();
    this.previewComponent.unload();
  }

  openNotePicker(): void {
    new NotePickerModal(this.app, (file) => {
      void this.openNote(file);
    }).open();
  }

  async openNote(file: TFile): Promise<void> {
    const existing = this.entries.find((e) => e.path === file.path);
    if (existing) {
      existing.expanded = true;
      this.persistState();
      await this.renderAll();
      this.scrollToNote(file.path);
      return;
    }

    this.entries.push({
      path: file.path,
      expanded: true,
      mode: this.getSettings().rightSidebarDefaultMode,
    });
    this.persistState();
    await this.renderAll();
    this.scrollToNote(file.path);
  }

  async removeNote(path: string): Promise<void> {
    this.clearSaveTimer(path);
    this.entries = this.entries.filter((e) => e.path !== path);
    this.persistState();
    await this.renderAll();
  }

  async clearAll(): Promise<void> {
    for (const timer of this.saveTimers.values()) {
      window.clearTimeout(timer);
    }
    this.saveTimers.clear();
    this.entries = [];
    this.persistState();
    await this.renderAll();
  }

  private scrollToNote(path: string): void {
    const el = this.stackEl?.querySelector(
      `[data-note-path="${CSS.escape(path)}"]`
    ) as HTMLElement | null;
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  private persistState(): void {
    this.app.workspace.requestSaveLayout();
  }

  private clearSaveTimer(path: string): void {
    const timer = this.saveTimers.get(path);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.saveTimers.delete(path);
    }
  }

  private updateToolbarState(): void {
    if (this.countEl) {
      this.countEl.setText(String(this.entries.length));
    }
    const empty = this.entries.length === 0;
    if (this.clearBtnEl) {
      this.clearBtnEl.disabled = empty;
    }
    if (this.collapseBtnEl) {
      this.collapseBtnEl.disabled = empty;
      const anyExpanded = this.entries.some((e) => e.expanded);
      this.collapseBtnEl.setAttribute(
        "aria-label",
        anyExpanded ? "Collapse all" : "Expand all"
      );
      this.collapseBtnEl.setAttribute(
        "title",
        anyExpanded ? "Collapse all" : "Expand all"
      );
    }
  }

  private async renderAll(): Promise<void> {
    const token = ++this.renderToken;
    if (!this.stackEl) return;
    this.stackEl.empty();

    // Drop entries whose files no longer exist
    const validEntries: RightNoteEntry[] = [];
    for (const entry of this.entries) {
      const file = this.app.vault.getAbstractFileByPath(entry.path);
      if (file instanceof TFile && file.extension === "md") {
        validEntries.push(entry);
      }
    }
    if (validEntries.length !== this.entries.length) {
      this.entries = validEntries;
      this.persistState();
    }

    this.updateToolbarState();

    if (this.entries.length === 0) {
      const emptyEl = this.stackEl.createDiv({ cls: "hm-right-empty" });
      emptyEl.createDiv({
        cls: "hm-right-empty-text",
        text: "No notes open in right sidebar.",
      });
      const openBtn = emptyEl.createEl("button", {
        cls: "hm-right-empty-btn",
        text: "Open a note",
        attr: { type: "button" },
      });
      openBtn.addEventListener("click", () => this.openNotePicker());
      return;
    }

    for (const entry of this.entries) {
      if (token !== this.renderToken) return;
      const file = this.app.vault.getAbstractFileByPath(entry.path);
      if (!(file instanceof TFile)) continue;
      await this.renderCard(entry, file, token);
    }
  }

  private async renderCard(
    entry: RightNoteEntry,
    file: TFile,
    token: number
  ): Promise<void> {
    const cardEl = this.stackEl.createDiv({
      cls: `hm-right-card${entry.expanded ? " is-expanded" : " is-collapsed"}`,
      attr: { "data-note-path": file.path },
    });

    const headerEl = cardEl.createDiv({ cls: "hm-right-card-header" });

    // Toggle expand / collapse (also draggable into notes & canvas)
    const mainClickEl = headerEl.createDiv({
      cls: "hm-right-card-toggle",
      attr: {
        role: "button",
        tabindex: "0",
        draggable: "true",
        "aria-expanded": entry.expanded ? "true" : "false",
        title: `${file.path} (drag to note or canvas)`,
      },
    });
    const chevronEl = mainClickEl.createSpan({ cls: "hm-right-card-chevron" });
    setIcon(chevronEl, "chevron-right");

    const fileIconEl = mainClickEl.createSpan({ cls: "hm-right-card-file-icon" });
    setIcon(fileIconEl, "file-text");

    mainClickEl.createSpan({ cls: "hm-right-card-title", text: file.basename });

    mainClickEl.addEventListener("click", () => {
      entry.expanded = !entry.expanded;
      this.persistState();
      void this.renderAll();
    });

    mainClickEl.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        entry.expanded = !entry.expanded;
        this.persistState();
        void this.renderAll();
      }
    });

    mainClickEl.addEventListener("dragstart", (evt) => {
      const dragManager = (
        this.app as unknown as {
          dragManager?: {
            dragFile: (
              ev: DragEvent,
              f: TFile,
              source?: string
            ) => unknown;
            onDragStart: (ev: DragEvent, draggable: unknown) => void;
          };
        }
      ).dragManager;

      cardEl.addClass("is-dragging");
      if (dragManager) {
        const draggable = dragManager.dragFile(evt, file, "heptabase-mode-right");
        dragManager.onDragStart(evt, draggable);
      } else if (evt.dataTransfer) {
        evt.dataTransfer.setData(
          "text/plain",
          this.app.fileManager.generateMarkdownLink(file, "")
        );
      }
    });

    mainClickEl.addEventListener("dragend", () => {
      cardEl.removeClass("is-dragging");
    });

    // Right-side header controls
    const controlsEl = headerEl.createDiv({ cls: "hm-right-card-controls" });

    const closeBtn = controlsEl.createEl("button", {
      cls: "hm-right-card-icon-btn is-close",
      attr: { type: "button", "aria-label": "Close note", title: "Close note" },
    });
    setIcon(closeBtn, "x");
    closeBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      void this.removeNote(file.path);
    });

    const modeBtn = controlsEl.createEl("button", {
      cls: `hm-right-card-icon-btn${entry.mode === "edit" ? " is-active" : ""}`,
      attr: {
        type: "button",
        "aria-label": entry.mode === "preview" ? "Edit note" : "Preview note",
        title: entry.mode === "preview" ? "Edit note" : "Preview note",
      },
    });
    setIcon(modeBtn, entry.mode === "preview" ? "eye" : "pencil");
    modeBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      entry.mode = entry.mode === "preview" ? "edit" : "preview";
      if (!entry.expanded) {
        entry.expanded = true;
      }
      this.persistState();
      void this.renderAll();
    });

    if (!entry.expanded) return;

    const contentWrap = cardEl.createDiv({ cls: "hm-right-card-content" });
    if (entry.mode === "edit") {
      await this.renderNoteEditor(file, contentWrap, token);
    } else {
      const bodyEl = contentWrap.createDiv({
        cls: "hm-right-card-body markdown-rendered",
      });
      await this.renderNotePreview(file, bodyEl, token);
    }
  }

  private async renderNotePreview(
    file: TFile,
    bodyEl: HTMLElement,
    token: number
  ): Promise<void> {
    const raw = await this.app.vault.cachedRead(file);
    if (token !== this.renderToken) return;

    bodyEl.empty();
    // Strip YAML frontmatter for clean card rendering
    const content = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
    if (!content) {
      bodyEl.createDiv({ cls: "hm-right-card-empty", text: "Empty note" });
      return;
    }

    await MarkdownRenderer.render(
      this.app,
      content,
      bodyEl,
      file.path,
      this.previewComponent
    );

    // Intercept internal wikilinks so clicking them opens inside the right sidebar stack
    bodyEl.querySelectorAll("a.internal-link").forEach((anchor) => {
      anchor.addEventListener("click", (evt) => {
        const href = anchor.getAttribute("data-href") ?? anchor.getAttribute("href");
        if (!href) return;
        const target = this.app.metadataCache.getFirstLinkpathDest(href, file.path);
        if (target instanceof TFile && target.extension === "md") {
          evt.preventDefault();
          evt.stopPropagation();
          void this.openNote(target);
        }
      });
    });
  }

  private async renderNoteEditor(
    file: TFile,
    container: HTMLElement,
    token: number
  ): Promise<void> {
    const raw = await this.app.vault.read(file);
    if (token !== this.renderToken) return;

    const textarea = container.createEl("textarea", {
      cls: "hm-right-card-editor",
      attr: { spellcheck: "false" },
    });
    textarea.value = raw;

    const autoResize = () => {
      textarea.style.height = "auto";
      textarea.style.height = `${Math.max(120, textarea.scrollHeight)}px`;
    };
    requestAnimationFrame(autoResize);

    textarea.addEventListener("input", () => {
      autoResize();
      this.clearSaveTimer(file.path);
      const timer = window.setTimeout(() => {
        this.saveTimers.delete(file.path);
        void this.app.vault.modify(file, textarea.value);
      }, 400);
      this.saveTimers.set(file.path, timer);
    });
  }
}
