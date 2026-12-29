import {
  App,
  Component,
  MarkdownRenderer,
  Menu,
  TFile,
  getAllTags,
  setIcon,
} from "obsidian";
import { DEFAULT_SETTINGS, HeptabaseModeSettings } from "../types";

type SortMode =
  | "mtime-desc"
  | "mtime-asc"
  | "ctime-desc"
  | "title-asc"
  | "title-desc";

type CustomFilter =
  | "none"
  | "has-content"
  | "empty"
  | "exclude-journals"
  | "journals-only";

const PAGE_SIZE = 40;

export class HeptabaseModeLibraryView extends Component {
  private app: App;
  private containerEl: HTMLElement;
  private getSettings: () => HeptabaseModeSettings;
  private query = "";
  private selectedType: string | null = null;
  private selectedAuthor: string | null = null;
  private selectedTag: string | null = null;
  private selectedWhiteboard: string | null = null;
  private uncategorizedOnly = false;
  private customFilter: CustomFilter = "none";
  private sortMode: SortMode = "mtime-desc";
  private limit = PAGE_SIZE;

  private filteredFiles: TFile[] = [];
  private renderedCount = 0;

  private gridEl!: HTMLElement;
  private scrollEl!: HTMLElement;
  private countEl!: HTMLElement;
  private filterButtons = new Map<string, HTMLButtonElement>();
  private previewComponent: Component | null = null;

  // Cached canvas -> set of referenced file paths
  private canvasCards = new Map<string, Set<string>>();
  private allWhiteboardCards = new Set<string>();
  private canvasIndexLoaded = false;

  private refreshTimer: number | null = null;
  private renderToken = 0;

  constructor(
    app: App,
    containerEl: HTMLElement,
    getSettings: () => HeptabaseModeSettings = () => DEFAULT_SETTINGS
  ) {
    super();
    this.app = app;
    this.containerEl = containerEl;
    this.getSettings = getSettings;
    this.limit = this.getPageSize();
  }

  private getPageSize(): number {
    const raw = this.getSettings().libraryPageSize;
    return Number.isFinite(raw) && raw >= 10 ? Math.floor(raw) : PAGE_SIZE;
  }

  private getJournalPrefix(): string {
    return this.getSettings().libraryJournalFolderPrefix.trim() || "Journals/";
  }

  async open(): Promise<void> {
    const root = this.containerEl;
    root.empty();
    root.addClass("hm-cl-root");

    // Top search row
    const topBar = root.createDiv({ cls: "hm-cl-topbar" });
    const searchWrap = topBar.createDiv({ cls: "hm-cl-search-wrap" });
    const searchIcon = searchWrap.createSpan({ cls: "hm-cl-search-icon" });
    setIcon(searchIcon, "search");
    const searchInput = searchWrap.createEl("input", {
      cls: "hm-cl-search-input",
      attr: { type: "text", placeholder: "Find a card..." },
    });
    searchInput.value = this.query;
    searchInput.addEventListener("input", () => {
      this.query = searchInput.value;
      this.limit = this.getPageSize();
      void this.renderCards();
    });

    // Filter bar row
    const filterBar = root.createDiv({ cls: "hm-cl-filterbar" });
    const filterLeft = filterBar.createDiv({ cls: "hm-cl-filter-group" });

    this.addFilterPill(filterLeft, "type", "layers", "Card type", true, (evt) =>
      this.showTypeMenu(evt)
    );
    this.addFilterPill(filterLeft, "author", "user", "Created by", true, (evt) =>
      this.showAuthorMenu(evt)
    );

    filterLeft.createDiv({ cls: "hm-cl-divider" });

    this.addFilterPill(filterLeft, "tag", "hash", "Tags", true, (evt) =>
      this.showTagMenu(evt)
    );
    this.addFilterPill(
      filterLeft,
      "whiteboard",
      "map",
      "Whiteboards",
      true,
      (evt) => {
        void this.showWhiteboardMenu(evt);
      }
    );
    this.addFilterPill(
      filterLeft,
      "uncategorized",
      "filter",
      "Uncategorized",
      false,
      () => {
        this.uncategorizedOnly = !this.uncategorizedOnly;
        this.limit = this.getPageSize();
        this.updateFilterLabels();
        void this.renderCards();
      }
    );
    this.addFilterPill(filterLeft, "custom", "sliders-horizontal", "Custom", true, (evt) =>
      this.showCustomMenu(evt)
    );

    const newFilterBtn = filterLeft.createEl("button", {
      cls: "hm-cl-new-filter-btn",
      attr: { type: "button", title: "Create a new card" },
    });
    const plusIcon = newFilterBtn.createSpan({ cls: "hm-cl-pill-icon" });
    setIcon(plusIcon, "plus");
    newFilterBtn.createSpan({ text: "New filter" });
    newFilterBtn.addEventListener("click", (evt) => this.showCustomMenu(evt));

    const sortBtn = filterBar.createEl("button", {
      cls: "hm-cl-sort-btn",
      attr: { type: "button", "aria-label": "Sort cards", title: "Sort cards" },
    });
    setIcon(sortBtn, "arrow-up-down");
    sortBtn.addEventListener("click", (evt) => this.showSortMenu(evt));

    // Scrollable grid area
    this.scrollEl = root.createDiv({ cls: "hm-cl-scroll" });
    this.gridEl = this.scrollEl.createDiv({ cls: "hm-cl-grid" });

    this.scrollEl.addEventListener("scroll", () => {
      const remaining =
        this.scrollEl.scrollHeight -
        this.scrollEl.scrollTop -
        this.scrollEl.clientHeight;
      if (remaining < 320 && this.renderedCount < this.filteredFiles.length) {
        this.limit += this.getPageSize();
        void this.appendCards(this.renderToken);
      }
    });

    // Bottom status bar
    const footer = root.createDiv({ cls: "hm-cl-footer" });
    this.countEl = footer.createSpan({ cls: "hm-cl-count", text: "Count 0" });

    this.registerEvent(this.app.vault.on("create", () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on("delete", () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on("rename", () => this.scheduleRefresh()));

    await this.buildCanvasIndex();
    this.updateFilterLabels();
    await this.renderCards();
  }

  async close(): Promise<void> {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.unloadPreviewComponent();
  }

  private resetPreviewComponent(): Component {
    this.unloadPreviewComponent();
    const comp = new Component();
    comp.load();
    this.previewComponent = comp;
    return comp;
  }

  private unloadPreviewComponent(): void {
    if (this.previewComponent) {
      this.previewComponent.unload();
      this.previewComponent = null;
    }
  }

  private addFilterPill(
    parent: HTMLElement,
    key: string,
    icon: string,
    label: string,
    hasChevron: boolean,
    onClick: (evt: MouseEvent) => void
  ): HTMLButtonElement {
    const btn = parent.createEl("button", {
      cls: "hm-cl-pill",
      attr: { type: "button" },
    });
    const iconEl = btn.createSpan({ cls: "hm-cl-pill-icon" });
    setIcon(iconEl, icon);
    btn.createSpan({ cls: "hm-cl-pill-label", text: label });
    if (hasChevron) {
      const chevronEl = btn.createSpan({ cls: "hm-cl-pill-chevron" });
      setIcon(chevronEl, "chevron-down");
    }
    btn.addEventListener("click", onClick);
    this.filterButtons.set(key, btn);
    return btn;
  }

  private updateFilterLabels(): void {
    const setPill = (key: string, label: string, active: boolean) => {
      const btn = this.filterButtons.get(key);
      if (!btn) return;
      const labelEl = btn.querySelector(".hm-cl-pill-label");
      if (labelEl) labelEl.textContent = label;
      btn.toggleClass("is-active", active);
    };

    setPill("type", this.selectedType ?? "Card type", this.selectedType !== null);
    setPill("author", this.selectedAuthor ?? "Created by", this.selectedAuthor !== null);
    setPill("tag", this.selectedTag ?? "Tags", this.selectedTag !== null);

    let wbLabel = "Whiteboards";
    if (this.selectedWhiteboard) {
      const parts = this.selectedWhiteboard.split("/");
      wbLabel = parts[parts.length - 1].replace(/\.canvas$/i, "");
    }
    setPill("whiteboard", wbLabel, this.selectedWhiteboard !== null);
    setPill("uncategorized", "Uncategorized", this.uncategorizedOnly);

    const customLabelMap: Record<CustomFilter, string> = {
      none: "Custom",
      "has-content": "Has content",
      empty: "Empty",
      "exclude-journals": "No journals",
      "journals-only": "Journals only",
    };
    setPill("custom", customLabelMap[this.customFilter], this.customFilter !== "none");
  }

  private showTypeMenu(evt: MouseEvent): void {
    const counts = new Map<string, number>();
    for (const file of this.app.vault.getMarkdownFiles()) {
      const t = this.getCardType(file);
      if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
    }

    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("All types")
        .setChecked(this.selectedType === null)
        .onClick(() => {
          this.selectedType = null;
          this.limit = this.getPageSize();
          this.updateFilterLabels();
          void this.renderCards();
        })
    );
    menu.addSeparator();

    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    for (const [typeName, count] of sorted.slice(0, 25)) {
      menu.addItem((item) =>
        item
          .setTitle(`${typeName} (${count})`)
          .setChecked(this.selectedType === typeName)
          .onClick(() => {
            this.selectedType = typeName;
            this.limit = this.getPageSize();
            this.updateFilterLabels();
            void this.renderCards();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private showAuthorMenu(evt: MouseEvent): void {
    const counts = new Map<string, number>();
    for (const file of this.app.vault.getMarkdownFiles()) {
      const author = this.getAuthor(file);
      if (author) counts.set(author, (counts.get(author) ?? 0) + 1);
    }

    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Anyone")
        .setChecked(this.selectedAuthor === null)
        .onClick(() => {
          this.selectedAuthor = null;
          this.limit = this.getPageSize();
          this.updateFilterLabels();
          void this.renderCards();
        })
    );

    if (counts.size > 0) {
      menu.addSeparator();
      for (const [author, count] of Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 25)) {
        menu.addItem((item) =>
          item
            .setTitle(`${author} (${count})`)
            .setChecked(this.selectedAuthor === author)
            .onClick(() => {
              this.selectedAuthor = author;
              this.limit = this.getPageSize();
              this.updateFilterLabels();
              void this.renderCards();
            })
        );
      }
    }
    menu.showAtMouseEvent(evt);
  }

  private showTagMenu(evt: MouseEvent): void {
    const counts = new Map<string, number>();
    for (const file of this.app.vault.getMarkdownFiles()) {
      const cache = this.app.metadataCache.getFileCache(file);
      if (!cache) continue;
      const tags = getAllTags(cache) ?? [];
      for (const tag of new Set(tags)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }

    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("All tags")
        .setChecked(this.selectedTag === null)
        .onClick(() => {
          this.selectedTag = null;
          this.limit = this.getPageSize();
          this.updateFilterLabels();
          void this.renderCards();
        })
    );
    menu.addSeparator();

    for (const [tag, count] of Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 35)) {
      menu.addItem((item) =>
        item
          .setTitle(`${tag} (${count})`)
          .setChecked(this.selectedTag === tag)
          .onClick(() => {
            this.selectedTag = tag;
            this.limit = this.getPageSize();
            this.updateFilterLabels();
            void this.renderCards();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private async showWhiteboardMenu(evt: MouseEvent): Promise<void> {
    if (!this.canvasIndexLoaded) {
      await this.buildCanvasIndex();
    }

    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("All whiteboards")
        .setChecked(this.selectedWhiteboard === null)
        .onClick(() => {
          this.selectedWhiteboard = null;
          this.limit = this.getPageSize();
          this.updateFilterLabels();
          void this.renderCards();
        })
    );
    menu.addSeparator();

    const canvases = this.app.vault
      .getFiles()
      .filter((f) => f.extension === "canvas")
      .sort((a, b) => a.basename.localeCompare(b.basename));

    for (const canvas of canvases.slice(0, 30)) {
      const count = this.canvasCards.get(canvas.path)?.size ?? 0;
      menu.addItem((item) =>
        item
          .setTitle(`${canvas.basename} (${count})`)
          .setChecked(this.selectedWhiteboard === canvas.path)
          .onClick(() => {
            this.selectedWhiteboard = canvas.path;
            this.limit = this.getPageSize();
            this.updateFilterLabels();
            void this.renderCards();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private showCustomMenu(evt: MouseEvent): void {
    const options: [CustomFilter, string][] = [
      ["none", "None"],
      ["exclude-journals", "Exclude journals"],
      ["journals-only", "Journals only"],
      ["has-content", "Has content"],
      ["empty", "Empty cards"],
    ];
    const menu = new Menu();
    for (const [val, label] of options) {
      menu.addItem((item) =>
        item
          .setTitle(label)
          .setChecked(this.customFilter === val)
          .onClick(() => {
            this.customFilter = val;
            this.limit = this.getPageSize();
            this.updateFilterLabels();
            void this.renderCards();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private showSortMenu(evt: MouseEvent): void {
    const options: [SortMode, string][] = [
      ["mtime-desc", "Modified (newest first)"],
      ["mtime-asc", "Modified (oldest first)"],
      ["ctime-desc", "Created (newest first)"],
      ["title-asc", "Title (A → Z)"],
      ["title-desc", "Title (Z → A)"],
    ];
    const menu = new Menu();
    for (const [val, label] of options) {
      menu.addItem((item) =>
        item
          .setTitle(label)
          .setChecked(this.sortMode === val)
          .onClick(() => {
            this.sortMode = val;
            this.limit = this.getPageSize();
            void this.renderCards();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.canvasIndexLoaded = false;
      void this.buildCanvasIndex().then(() => this.renderCards());
    }, 350);
  }

  private async buildCanvasIndex(): Promise<void> {
    this.canvasCards.clear();
    this.allWhiteboardCards.clear();

    const canvases = this.app.vault.getFiles().filter((f) => f.extension === "canvas");
    for (const canvas of canvases) {
      const cardSet = new Set<string>();
      try {
        const raw = await this.app.vault.cachedRead(canvas);
        const parsed = JSON.parse(raw) as { nodes?: { type?: string; file?: string }[] };
        for (const node of parsed.nodes ?? []) {
          if (node.type === "file" && typeof node.file === "string") {
            cardSet.add(node.file);
            this.allWhiteboardCards.add(node.file);
          }
        }
      } catch {
        // Ignore malformed canvas JSON
      }
      this.canvasCards.set(canvas.path, cardSet);
    }
    this.canvasIndexLoaded = true;
  }

  private getCardType(file: TFile): string | null {
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const raw: unknown = fm?.type;
    if (typeof raw === "string" && raw.trim()) return raw.trim();
    if (Array.isArray(raw) && typeof raw[0] === "string" && raw[0].trim()) {
      return raw[0].trim();
    }
    if (file.path.startsWith(this.getJournalPrefix())) return "journal";
    return null;
  }

  private getAuthor(file: TFile): string | null {
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const raw: unknown = fm?.author ?? fm?.created_by;
    if (typeof raw === "string" && raw.trim()) return raw.trim();
    if (Array.isArray(raw) && typeof raw[0] === "string" && raw[0].trim()) {
      return raw[0].trim();
    }
    return null;
  }

  private getFilteredFiles(): TFile[] {
    const q = this.query.trim().toLowerCase();

    const files = this.app.vault.getMarkdownFiles().filter((file) => {
      if (q) {
        const matchName = file.basename.toLowerCase().includes(q);
        const matchPath = file.path.toLowerCase().includes(q);
        if (!matchName && !matchPath) return false;
      }

      if (this.selectedType !== null && this.getCardType(file) !== this.selectedType) {
        return false;
      }

      if (this.selectedAuthor !== null && this.getAuthor(file) !== this.selectedAuthor) {
        return false;
      }

      if (this.selectedTag !== null) {
        const cache = this.app.metadataCache.getFileCache(file);
        const tags = cache ? getAllTags(cache) ?? [] : [];
        if (!tags.includes(this.selectedTag)) return false;
      }

      if (this.selectedWhiteboard !== null) {
        const set = this.canvasCards.get(this.selectedWhiteboard);
        if (!set || !set.has(file.path)) return false;
      }

      if (this.uncategorizedOnly) {
        const cache = this.app.metadataCache.getFileCache(file);
        const tags = cache ? getAllTags(cache) ?? [] : [];
        if (tags.length > 0 || this.allWhiteboardCards.has(file.path)) {
          return false;
        }
      }

      if (
        this.customFilter === "exclude-journals" &&
        file.path.startsWith(this.getJournalPrefix())
      ) {
        return false;
      }
      if (
        this.customFilter === "journals-only" &&
        !file.path.startsWith(this.getJournalPrefix())
      ) {
        return false;
      }
      if (this.customFilter === "has-content" && file.stat.size <= 4) {
        return false;
      }
      if (this.customFilter === "empty" && file.stat.size > 4) {
        return false;
      }

      return true;
    });

    files.sort((a, b) => {
      switch (this.sortMode) {
        case "mtime-asc":
          return a.stat.mtime - b.stat.mtime;
        case "ctime-desc":
          return b.stat.ctime - a.stat.ctime;
        case "title-asc":
          return a.basename.localeCompare(b.basename, "zh-CN");
        case "title-desc":
          return b.basename.localeCompare(a.basename, "zh-CN");
        case "mtime-desc":
        default:
          return b.stat.mtime - a.stat.mtime;
      }
    });

    return files;
  }

  private async renderCards(): Promise<void> {
    const token = ++this.renderToken;
    this.resetPreviewComponent();
    this.gridEl.empty();
    this.renderedCount = 0;

    this.filteredFiles = this.getFilteredFiles();
    this.countEl.setText(`Count ${this.filteredFiles.length}`);

    if (this.filteredFiles.length === 0) {
      this.gridEl.createDiv({ cls: "hm-cl-empty", text: "No matching cards." });
      return;
    }

    await this.appendCards(token);
  }

  private async appendCards(token: number): Promise<void> {
    const start = this.renderedCount;
    const end = Math.min(this.limit, this.filteredFiles.length);
    if (start >= end) return;

    this.renderedCount = end;
    const slice = this.filteredFiles.slice(start, end);
    const previewJobs: { file: TFile; el: HTMLElement }[] = [];

    for (const file of slice) {
      const card = this.gridEl.createDiv({
        cls: "hm-cl-card",
        attr: { role: "button", tabindex: "0", title: file.path },
      });

      card.createDiv({ cls: "hm-cl-card-title", text: file.basename });
      const bodyEl = card.createDiv({ cls: "hm-cl-card-body markdown-rendered" });

      const open = () => void this.openFile(file);
      card.addEventListener("click", (evt) => {
        // Don't double-open if user clicked an internal link inside preview
        if ((evt.target as HTMLElement)?.closest("a")) return;
        open();
      });
      card.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter" || evt.key === " ") {
          evt.preventDefault();
          open();
        }
      });

      previewJobs.push({ file, el: bodyEl });
    }

    for (const job of previewJobs) {
      if (token !== this.renderToken) return;
      await this.renderCardBody(job.file, job.el, token);
    }
  }

  private async renderCardBody(
    file: TFile,
    container: HTMLElement,
    token: number
  ): Promise<void> {
    const raw = await this.app.vault.cachedRead(file);
    if (token !== this.renderToken || !this.previewComponent) return;

    // Strip YAML frontmatter
    let content = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
    if (!content) return;

    // Strip leading H1 if it repeats the filename
    const h1Match = /^#\s+(.+)\r?\n?/.exec(content);
    if (h1Match && h1Match[1].trim() === file.basename.trim()) {
      content = content.slice(h1Match[0].length).trim();
    }
    if (!content) return;

    // Limit raw preview length so rendering stays snappy on huge notes
    const snippet = content.length > 900 ? content.slice(0, 900) : content;
    await MarkdownRenderer.render(
      this.app,
      snippet,
      container,
      file.path,
      this.previewComponent
    );
  }

  private async openFile(file: TFile): Promise<void> {
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file);
  }
}
