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
  private cardComponents = new Map<string, Component>();
  private saveTimers = new Map<string, number>();
  private pendingContents = new Map<string, string>();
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
      void this.toggleCollapseAll();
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
        const bodyEl = this.findCardEl(file.path)?.querySelector(
          ".hm-right-card-body"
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
        const pending = this.pendingContents.get(oldPath);
        if (pending !== undefined) {
          this.pendingContents.delete(oldPath);
          this.pendingContents.set(file.path, pending);
        }
        const timer = this.saveTimers.get(oldPath);
        if (timer !== undefined) {
          this.saveTimers.delete(oldPath);
          this.saveTimers.set(file.path, timer);
        }
        const comp = this.cardComponents.get(oldPath);
        if (comp) {
          this.cardComponents.delete(oldPath);
          this.cardComponents.set(file.path, comp);
        }
        if (changed) {
          this.persistState();
          void this.renderAll();
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        this.clearSaveTimer(file.path);
        this.pendingContents.delete(file.path);
        this.unloadCardComponent(file.path);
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
    await this.flushAllSaves();
    this.unloadAllCardComponents();
  }

  openNotePicker(): void {
    new NotePickerModal(this.app, (file) => {
      void this.openNote(file);
    }).open();
  }

  async openNote(file: TFile): Promise<void> {
    const existing = this.entries.find((e) => e.path === file.path);
    if (existing) {
      if (!existing.expanded) {
        existing.expanded = true;
        this.persistState();
        await this.updateCard(existing);
      }
      this.scrollToNote(file.path);
      return;
    }

    const entry: RightNoteEntry = {
      path: file.path,
      expanded: true,
      mode: this.getSettings().rightSidebarDefaultMode,
    };
    const wasEmpty = this.entries.length === 0;
    this.entries.push(entry);
    this.persistState();
    if (wasEmpty) {
      await this.renderAll();
    } else {
      this.updateToolbarState();
      await this.renderCard(entry, file, this.renderToken);
    }
    this.scrollToNote(file.path);
  }

  async removeNote(path: string): Promise<void> {
    await this.flushSave(path);
    this.unloadCardComponent(path);
    this.entries = this.entries.filter((e) => e.path !== path);
    this.persistState();
    const cardEl = this.findCardEl(path);
    if (cardEl && this.entries.length > 0) {
      cardEl.remove();
      this.updateToolbarState();
    } else {
      await this.renderAll();
    }
  }

  async clearAll(): Promise<void> {
    await this.flushAllSaves();
    this.unloadAllCardComponents();
    this.entries = [];
    this.persistState();
    await this.renderAll();
  }

  private async toggleCollapseAll(): Promise<void> {
    const anyExpanded = this.entries.some((e) => e.expanded);
    if (anyExpanded) {
      await this.flushAllSaves();
    }
    for (const entry of this.entries) {
      entry.expanded = !anyExpanded;
    }
    this.persistState();
    await this.renderAll();
  }

  private findCardEl(path: string): HTMLElement | null {
    return (
      this.stackEl?.querySelector<HTMLElement>(
        `[data-note-path="${CSS.escape(path)}"]`
      ) ?? null
    );
  }

  private scrollToNote(path: string): void {
    this.findCardEl(path)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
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

  private async flushSave(path: string): Promise<void> {
    this.clearSaveTimer(path);
    const content = this.pendingContents.get(path);
    if (content === undefined) return;
    this.pendingContents.delete(path);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) {
      await this.app.vault.process(file, () => content);
    }
  }

  private async flushAllSaves(): Promise<void> {
    const paths = Array.from(
      new Set([...this.saveTimers.keys(), ...this.pendingContents.keys()])
    );
    await Promise.all(paths.map((p) => this.flushSave(p)));
  }

  private resetCardComponent(path: string): Component {
    this.unloadCardComponent(path);
    const comp = new Component();
    comp.load();
    this.cardComponents.set(path, comp);
    return comp;
  }

  private unloadCardComponent(path: string): void {
    const comp = this.cardComponents.get(path);
    if (comp) {
      comp.unload();
      this.cardComponents.delete(path);
    }
  }

  private unloadAllCardComponents(): void {
    for (const comp of this.cardComponents.values()) {
      comp.unload();
    }
    this.cardComponents.clear();
  }

  private async updateCard(entry: RightNoteEntry): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(entry.path);
    if (!(file instanceof TFile)) {
      await this.removeNote(entry.path);
      return;
    }
    const existingEl = this.findCardEl(entry.path);
    if (!existingEl) {
      await this.renderAll();
      return;
    }
    const newEl = await this.buildCardEl(entry, file, this.renderToken);
    if (newEl && existingEl.isConnected) {
      existingEl.replaceWith(newEl);
    }
    this.updateToolbarState();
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
    await this.flushAllSaves();
    const token = ++this.renderToken;
    if (!this.stackEl) return;
    this.unloadAllCardComponents();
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
    const cardEl = await this.buildCardEl(entry, file, token);
    if (cardEl && token === this.renderToken) {
      this.stackEl.appendChild(cardEl);
    }
  }

  private async buildCardEl(
    entry: RightNoteEntry,
    file: TFile,
    token: number
  ): Promise<HTMLElement | null> {
    const cardEl = createDiv({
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

    const toggleExpand = async () => {
      if (entry.expanded) {
        await this.flushSave(file.path);
        this.unloadCardComponent(file.path);
      }
      entry.expanded = !entry.expanded;
      this.persistState();
      await this.updateCard(entry);
    };

    mainClickEl.addEventListener("click", () => {
      void toggleExpand();
    });

    mainClickEl.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        void toggleExpand();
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
      void (async () => {
        if (entry.mode === "edit") {
          await this.flushSave(file.path);
        }
        entry.mode = entry.mode === "preview" ? "edit" : "preview";
        if (!entry.expanded) {
          entry.expanded = true;
        }
        this.persistState();
        await this.updateCard(entry);
      })();
    });

    if (!entry.expanded) return cardEl;

    const contentWrap = cardEl.createDiv({ cls: "hm-right-card-content" });
    if (entry.mode === "edit") {
      await this.renderNoteEditor(file, contentWrap, token);
    } else {
      const bodyEl = contentWrap.createDiv({
        cls: "hm-right-card-body markdown-rendered",
      });
      await this.renderNotePreview(file, bodyEl, token);
    }
    return token === this.renderToken ? cardEl : null;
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
      this.unloadCardComponent(file.path);
      bodyEl.createDiv({ cls: "hm-right-card-empty", text: "Empty note" });
      return;
    }

    const comp = this.resetCardComponent(file.path);
    await MarkdownRenderer.render(
      this.app,
      content,
      bodyEl,
      file.path,
      comp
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
    this.unloadCardComponent(file.path);
    const raw = await this.app.vault.read(file);
    if (token !== this.renderToken) return;

    const textarea = container.createEl("textarea", {
      cls: "hm-right-card-editor",
      attr: { spellcheck: "false" },
    });
    textarea.value = raw;

    const autoResize = () => {
      textarea.setCssProps({ height: "" });
      textarea.setCssProps({ height: `${Math.max(120, textarea.scrollHeight)}px` });
    };
    window.requestAnimationFrame(autoResize);

    textarea.addEventListener("input", () => {
      autoResize();
      this.pendingContents.set(file.path, textarea.value);
      this.clearSaveTimer(file.path);
      const timer = window.setTimeout(() => {
        this.saveTimers.delete(file.path);
        void this.flushSave(file.path);
      }, 400);
      this.saveTimers.set(file.path, timer);
    });

    textarea.addEventListener("blur", () => {
      void this.flushSave(file.path);
    });
  }
}
