import {
  App,
  Component,
  Menu,
  TFile,
  getAllTags,
  setIcon,
} from "obsidian";

type SortMode = "name-asc" | "name-desc" | "mtime-desc" | "mtime-asc";

export interface TagsViewState {
  selectedTag?: string | null;
  hiddenColumnsByTag?: Record<string, string[]>;
}

interface TagNode {
  fullTag: string; // e.g. "projects/alpha" (without leading '#')
  label: string;   // e.g. "alpha"
  directCount: number;
  totalCount: number;
  children: TagNode[];
}

const SKIP_PROP_KEYS = new Set(["position", "tags", "tag", "cssclasses"]);

export class HeptabaseModeTagsView extends Component {
  private app: App;
  private containerEl: HTMLElement;
  private onAddTagToTabGroup?: (fullTag: string) => void;
  private tagSearchQuery = "";
  private rowSearchQuery = "";
  private rowSearchOpen = false;
  private selectedTag: string | null = null;
  private includeSubtags = true;
  private sortMode: SortMode = "name-asc";
  private expandedTags = new Set<string>();

  // Per-tag hidden columns (persisted in view state)
  private hiddenColumnsByTag = new Map<string, Set<string>>();
  private propsPopoverOpen = false;
  private propsSearchQuery = "";
  private propsPopoverEl: HTMLElement | null = null;

  private tagFilesMap = new Map<string, Set<string>>();
  private allTagsTree: TagNode[] = [];
  private filesByPath = new Map<string, TFile>();

  private tagListEl!: HTMLElement;
  private rightPaneEl!: HTMLElement;
  private refreshTimer: number | null = null;

  constructor(
    app: App,
    containerEl: HTMLElement,
    onAddTagToTabGroup?: (fullTag: string) => void
  ) {
    super();
    this.app = app;
    this.containerEl = containerEl;
    this.onAddTagToTabGroup = onAddTagToTabGroup;
  }

  selectTag(fullTag: string): void {
    const normalized = fullTag.replace(/^#/, "").trim();
    if (!normalized) return;
    this.selectedTag = normalized;
    this.propsSearchQuery = "";
    this.closePropsPopover();
    this.persistState();
    if (this.tagListEl && this.rightPaneEl) {
      this.renderTagList();
      this.renderRightPane();
    }
  }

  getState(): TagsViewState {
    const serialized: Record<string, string[]> = {};
    for (const [tag, set] of this.hiddenColumnsByTag.entries()) {
      if (set.size > 0) serialized[tag] = Array.from(set);
    }
    return {
      selectedTag: this.selectedTag,
      hiddenColumnsByTag: serialized,
    };
  }

  applyState(state: TagsViewState): void {
    if (state?.selectedTag !== undefined) {
      this.selectedTag = state.selectedTag;
    }
    if (state?.hiddenColumnsByTag && typeof state.hiddenColumnsByTag === "object") {
      this.hiddenColumnsByTag.clear();
      for (const [tag, cols] of Object.entries(state.hiddenColumnsByTag)) {
        if (Array.isArray(cols)) {
          this.hiddenColumnsByTag.set(
            tag,
            new Set(cols.filter((c): c is string => typeof c === "string"))
          );
        }
      }
    }
    if (this.tagListEl && this.rightPaneEl) {
      this.renderTagList();
      this.renderRightPane();
    }
  }

  async open(): Promise<void> {
    const root = this.containerEl;
    root.empty();
    root.addClass("hm-tg-root");

    this.registerDomEvent(activeDocument, "mousedown", (evt: MouseEvent) => {
      if (!this.propsPopoverOpen || !this.propsPopoverEl) return;
      const target = evt.target as Node | null;
      if (
        target &&
        !this.propsPopoverEl.contains(target) &&
        !this.rightPaneEl?.querySelector(".hm-tg-props-btn")?.contains(target)
      ) {
        this.closePropsPopover();
      }
    });
    this.registerDomEvent(activeDocument, "keydown", (evt: KeyboardEvent) => {
      if (evt.key === "Escape" && this.propsPopoverOpen) {
        this.closePropsPopover();
      }
    });

    // Left pane: tags list
    const leftPane = root.createDiv({ cls: "hm-tg-left" });
    const tagSearchWrap = leftPane.createDiv({ cls: "hm-tg-tag-search-wrap" });
    const tagSearchIcon = tagSearchWrap.createSpan({ cls: "hm-tg-search-icon" });
    setIcon(tagSearchIcon, "search");
    const tagSearchInput = tagSearchWrap.createEl("input", {
      cls: "hm-tg-tag-search-input",
      attr: { type: "text", placeholder: "Find a tag..." },
    });
    tagSearchInput.value = this.tagSearchQuery;
    tagSearchInput.addEventListener("input", () => {
      this.tagSearchQuery = tagSearchInput.value;
      this.renderTagList();
    });

    this.tagListEl = leftPane.createDiv({ cls: "hm-tg-tag-list" });

    // Right pane: table database view
    this.rightPaneEl = root.createDiv({ cls: "hm-tg-right" });

    this.registerEvent(this.app.vault.on("create", () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on("delete", () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on("rename", () => this.scheduleRefresh()));
    this.registerEvent(
      this.app.metadataCache.on("changed", () => this.scheduleRefresh())
    );

    this.buildTagIndex();
    if (!this.selectedTag && this.allTagsTree.length > 0) {
      this.selectedTag = this.allTagsTree[0].fullTag;
    }
    this.renderTagList();
    this.renderRightPane();
  }

  async close(): Promise<void> {
    this.closePropsPopover();
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  onHide(): void {
    this.closePropsPopover();
  }

  private persistState(): void {
    this.app.workspace.requestSaveLayout();
  }

  private getHiddenSetForTag(tag: string | null): Set<string> {
    if (!tag) return new Set();
    let set = this.hiddenColumnsByTag.get(tag);
    if (!set) {
      set = new Set();
      this.hiddenColumnsByTag.set(tag, set);
    }
    return set;
  }

  private closePropsPopover(): void {
    this.propsPopoverOpen = false;
    this.propsPopoverEl?.remove();
    this.propsPopoverEl = null;
    this.rightPaneEl
      ?.querySelector(".hm-tg-props-btn")
      ?.removeClass("is-active");
  }

  private togglePropsPopover(): void {
    if (this.propsPopoverOpen) {
      this.closePropsPopover();
      return;
    }
    this.propsPopoverOpen = true;
    this.rightPaneEl
      ?.querySelector(".hm-tg-props-btn")
      ?.addClass("is-active");
    this.renderPropsPopover();
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.buildTagIndex();
      this.renderTagList();
      this.renderRightPane();
    }, 350);
  }

  private buildTagIndex(): void {
    const tagFilesMap = new Map<string, Set<string>>();
    const filesByPath = new Map<string, TFile>();

    for (const file of this.app.vault.getMarkdownFiles()) {
      filesByPath.set(file.path, file);
      const cache = this.app.metadataCache.getFileCache(file);
      if (!cache) continue;
      const tags = getAllTags(cache) ?? [];
      for (const raw of tags) {
        const clean = raw.replace(/^#/, "").trim();
        if (!clean) continue;
        let set = tagFilesMap.get(clean);
        if (!set) {
          set = new Set<string>();
          tagFilesMap.set(clean, set);
        }
        set.add(file.path);
      }
    }

    // Build nested hierarchy tree for tags with "/"
    const nodeMap = new Map<string, TagNode>();
    const ensureNode = (fullTag: string): TagNode => {
      let node = nodeMap.get(fullTag);
      if (node) return node;
      const parts = fullTag.split("/");
      node = {
        fullTag,
        label: parts[parts.length - 1],
        directCount: tagFilesMap.get(fullTag)?.size ?? 0,
        totalCount: 0,
        children: [],
      };
      nodeMap.set(fullTag, node);
      if (parts.length > 1) {
        const parentTag = parts.slice(0, -1).join("/");
        const parentNode = ensureNode(parentTag);
        if (!parentNode.children.some((c) => c.fullTag === fullTag)) {
          parentNode.children.push(node);
        }
      }
      return node;
    };

    for (const tag of tagFilesMap.keys()) {
      ensureNode(tag);
    }

    // Compute total distinct file count per subtree & sort children
    const computeSubtreeFiles = (node: TagNode): Set<string> => {
      const files = new Set<string>(tagFilesMap.get(node.fullTag) ?? []);
      for (const child of node.children) {
        for (const p of computeSubtreeFiles(child)) {
          files.add(p);
        }
      }
      node.children.sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));
      node.totalCount = files.size;
      return files;
    };

    const roots = Array.from(nodeMap.values())
      .filter((n) => !n.fullTag.includes("/"))
      .sort((a, b) => b.totalCount - a.totalCount || a.label.localeCompare(b.label, "zh-CN"));

    for (const root of roots) {
      computeSubtreeFiles(root);
    }
    // Re-sort after totalCount is populated
    roots.sort((a, b) => b.totalCount - a.totalCount || a.label.localeCompare(b.label, "zh-CN"));

    this.tagFilesMap = tagFilesMap;
    this.filesByPath = filesByPath;
    this.allTagsTree = roots;
  }

  private tagMatchesSubtree(node: TagNode, query: string): boolean {
    if (
      node.fullTag.toLowerCase().includes(query) ||
      node.label.toLowerCase().includes(query)
    ) {
      return true;
    }
    return node.children.some((c) => this.tagMatchesSubtree(c, query));
  }

  private renderTagList(): void {
    if (!this.tagListEl) return;
    this.tagListEl.empty();

    const q = this.tagSearchQuery.trim().toLowerCase().replace(/^#/, "");
    const visibleRoots = q
      ? this.allTagsTree.filter((n) => this.tagMatchesSubtree(n, q))
      : this.allTagsTree;

    if (visibleRoots.length === 0) {
      this.tagListEl.createDiv({
        cls: "hm-tg-empty-left",
        text: q ? "No matching tags." : "No tags found.",
      });
      return;
    }

    for (const node of visibleRoots) {
      this.renderTagNode(this.tagListEl, node, 0, q);
    }
  }

  private renderTagNode(
    parent: HTMLElement,
    node: TagNode,
    depth: number,
    query: string
  ): void {
    const visibleChildren = query
      ? node.children.filter((c) => this.tagMatchesSubtree(c, query))
      : node.children;
    const hasChildren = node.children.length > 0;
    const isExpanded =
      hasChildren &&
      (query ? visibleChildren.length > 0 : this.expandedTags.has(node.fullTag));

    const row = parent.createDiv({
      cls: `hm-tg-tag-row${this.selectedTag === node.fullTag ? " is-active" : ""}`,
    });
    row.setCssProps({ "--hm-tg-indent": `${6 + depth * 16}px` });

    if (hasChildren) {
      const toggleBtn = row.createEl("button", {
        cls: `hm-tg-tag-toggle${isExpanded ? " is-expanded" : ""}`,
        attr: {
          type: "button",
          "aria-label": isExpanded ? "Collapse" : "Expand",
          "aria-expanded": isExpanded ? "true" : "false",
        },
      });
      setIcon(toggleBtn, "chevron-right");
      toggleBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        if (this.expandedTags.has(node.fullTag)) {
          this.expandedTags.delete(node.fullTag);
        } else {
          this.expandedTags.add(node.fullTag);
        }
        this.renderTagList();
      });
    } else {
      row.createSpan({ cls: "hm-tg-tag-toggle-spacer" });
    }

    const btn = row.createEl("button", {
      cls: "hm-tg-tag-btn",
      attr: { type: "button", title: `#${node.fullTag}` },
    });
    btn.createSpan({ cls: "hm-tg-tag-hash", text: "#" });
    btn.createSpan({ cls: "hm-tg-tag-label", text: node.label });
    btn.createSpan({
      cls: "hm-tg-tag-count",
      text: String(this.includeSubtags ? node.totalCount : node.directCount || node.totalCount),
    });

    btn.addEventListener("click", () => {
      this.selectedTag = node.fullTag;
      this.propsSearchQuery = "";
      this.closePropsPopover();
      this.persistState();
      this.renderTagList();
      this.renderRightPane();
    });

    if (this.onAddTagToTabGroup) {
      btn.addEventListener("contextmenu", (evt) => {
        evt.preventDefault();
        const menu = new Menu();
        menu.addItem((item) =>
          item
            .setTitle("Add to tab group")
            .setIcon("plus-circle")
            .onClick(() => {
              this.onAddTagToTabGroup?.(node.fullTag);
            })
        );
        menu.showAtMouseEvent(evt);
      });
    }

    if (isExpanded && visibleChildren.length > 0) {
      for (const child of visibleChildren) {
        this.renderTagNode(parent, child, depth + 1, query);
      }
    }
  }

  private getFilesForSelectedTag(): TFile[] {
    if (!this.selectedTag) return [];
    const paths = new Set<string>();
    const direct = this.tagFilesMap.get(this.selectedTag);
    if (direct) {
      for (const p of direct) paths.add(p);
    }
    if (this.includeSubtags) {
      const prefix = `${this.selectedTag}/`;
      for (const [tag, set] of this.tagFilesMap.entries()) {
        if (tag.startsWith(prefix)) {
          for (const p of set) paths.add(p);
        }
      }
    }

    const q = this.rowSearchQuery.trim().toLowerCase();
    const files: TFile[] = [];
    for (const p of paths) {
      const file = this.filesByPath.get(p);
      if (!file) continue;
      if (
        q &&
        !file.basename.toLowerCase().includes(q) &&
        !file.path.toLowerCase().includes(q)
      ) {
        continue;
      }
      files.push(file);
    }

    files.sort((a, b) => {
      switch (this.sortMode) {
        case "name-desc":
          return b.basename.localeCompare(a.basename, "zh-CN");
        case "mtime-desc":
          return b.stat.mtime - a.stat.mtime;
        case "mtime-asc":
          return a.stat.mtime - b.stat.mtime;
        case "name-asc":
        default:
          return a.basename.localeCompare(b.basename, "zh-CN");
      }
    });

    return files;
  }

  private getAllColumnsWithCounts(files: TFile[]): { name: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const file of files) {
      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (!fm) continue;
      for (const key of Object.keys(fm)) {
        if (SKIP_PROP_KEYS.has(key.toLowerCase())) continue;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"))
      .map(([name, count]) => ({ name, count }));
  }

  private getVisibleColumns(files: TFile[]): string[] {
    const hidden = this.getHiddenSetForTag(this.selectedTag);
    return this.getAllColumnsWithCounts(files)
      .map((c) => c.name)
      .filter((name) => !hidden.has(name));
  }

  private formatCellValue(value: unknown): string {
    if (value === null || value === undefined) return "";
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      typeof value === "bigint"
    ) {
      return String(value);
    }
    if (Array.isArray(value)) {
      return value
        .map((v: unknown) => this.formatCellValue(v).trim())
        .filter(Boolean)
        .join(", ");
    }
    if (typeof value === "object") {
      try {
        return JSON.stringify(value);
      } catch {
        return "";
      }
    }
    return "";
  }

  private renderRightPane(): void {
    if (!this.rightPaneEl) return;
    this.rightPaneEl.empty();

    // Top bar matching screenshot: Table tab on left, filter/sort/search/more icons on right
    const topBar = this.rightPaneEl.createDiv({ cls: "hm-tg-topbar" });
    const tabGroup = topBar.createDiv({ cls: "hm-tg-tabs" });
    const tableTab = tabGroup.createEl("button", {
      cls: "hm-tg-tab is-active",
      attr: { type: "button" },
    });
    const tabIcon = tableTab.createSpan({ cls: "hm-tg-tab-icon" });
    setIcon(tabIcon, "table-2");
    tableTab.createSpan({ text: "Table" });

    const actions = topBar.createDiv({ cls: "hm-tg-actions" });

    if (this.rowSearchOpen) {
      const inlineSearch = actions.createEl("input", {
        cls: "hm-tg-row-search-input",
        attr: { type: "text", placeholder: "Filter by name..." },
      });
      inlineSearch.value = this.rowSearchQuery;
      inlineSearch.addEventListener("input", () => {
        this.rowSearchQuery = inlineSearch.value;
        this.renderTableBodyOnly();
      });
      window.requestAnimationFrame(() => inlineSearch.focus());
    }

    const propsBtn = actions.createEl("button", {
      cls: `hm-tg-props-btn${this.propsPopoverOpen ? " is-active" : ""}`,
      attr: { type: "button", title: "Choose columns" },
    });
    const propsIcon = propsBtn.createSpan({ cls: "hm-tg-icon-inline" });
    setIcon(propsIcon, "columns-3");
    propsBtn.createSpan({ text: "Properties" });
    propsBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.togglePropsPopover();
    });

    const filterBtn = actions.createEl("button", {
      cls: "hm-tg-icon-btn",
      attr: { type: "button", "aria-label": "Filter", title: "Filter" },
    });
    setIcon(filterBtn, "filter");
    filterBtn.addEventListener("click", (evt) => this.showFilterMenu(evt));

    const sortBtn = actions.createEl("button", {
      cls: "hm-tg-icon-btn",
      attr: { type: "button", "aria-label": "Sort", title: "Sort" },
    });
    setIcon(sortBtn, "arrow-up-down");
    sortBtn.addEventListener("click", (evt) => this.showSortMenu(evt));

    const searchBtn = actions.createEl("button", {
      cls: `hm-tg-icon-btn${this.rowSearchOpen ? " is-active" : ""}`,
      attr: { type: "button", "aria-label": "Search", title: "Search" },
    });
    setIcon(searchBtn, "search");
    searchBtn.addEventListener("click", () => {
      this.rowSearchOpen = !this.rowSearchOpen;
      if (!this.rowSearchOpen) this.rowSearchQuery = "";
      this.renderRightPane();
    });

    const moreBtn = actions.createEl("button", {
      cls: "hm-tg-icon-btn",
      attr: { type: "button", "aria-label": "More options", title: "More options" },
    });
    setIcon(moreBtn, "more-horizontal");
    moreBtn.addEventListener("click", (evt) => this.showMoreMenu(evt));

    // Table container
    this.rightPaneEl.createDiv({ cls: "hm-tg-table-scroll" });
    this.renderTableBodyOnly();

    if (this.propsPopoverOpen) {
      this.renderPropsPopover();
    }
  }

  private renderPropsPopover(): void {
    this.propsPopoverEl?.remove();
    const topBar = this.rightPaneEl?.querySelector<HTMLElement>(".hm-tg-topbar");
    if (!topBar || !this.propsPopoverOpen) return;

    const popover = topBar.createDiv({ cls: "hm-tg-props-popover" });
    this.propsPopoverEl = popover;

    const header = popover.createDiv({ cls: "hm-tg-props-header" });
    header.createSpan({ cls: "hm-tg-props-title", text: "Properties" });

    const files = this.getFilesForSelectedTag();
    const allCols = this.getAllColumnsWithCounts(files);
    const hiddenSet = this.getHiddenSetForTag(this.selectedTag);

    const quick = header.createDiv({ cls: "hm-tg-props-quick" });
    const showAllBtn = quick.createEl("button", {
      cls: "hm-tg-props-link-btn",
      text: "Show all",
      attr: { type: "button" },
    });
    showAllBtn.addEventListener("click", () => {
      hiddenSet.clear();
      this.persistState();
      this.renderTableBodyOnly();
      this.renderPropsPopover();
    });

    const hideAllBtn = quick.createEl("button", {
      cls: "hm-tg-props-link-btn",
      text: "Hide all",
      attr: { type: "button" },
    });
    hideAllBtn.addEventListener("click", () => {
      for (const col of allCols) hiddenSet.add(col.name);
      this.persistState();
      this.renderTableBodyOnly();
      this.renderPropsPopover();
    });

    const searchWrap = popover.createDiv({ cls: "hm-tg-props-search-wrap" });
    const searchInput = searchWrap.createEl("input", {
      cls: "hm-tg-props-search-input",
      attr: { type: "text", placeholder: "Filter properties..." },
    });
    searchInput.value = this.propsSearchQuery;

    const listEl = popover.createDiv({ cls: "hm-tg-props-list" });

    const renderList = () => {
      listEl.empty();
      const q = this.propsSearchQuery.trim().toLowerCase();

      // Pinned Name column
      if (!q || "name".includes(q)) {
        const nameRow = listEl.createDiv({ cls: "hm-tg-props-item is-pinned" });
        const cb = nameRow.createEl("input", {
          cls: "hm-tg-props-checkbox",
          attr: { type: "checkbox" },
        });
        cb.checked = true;
        cb.disabled = true;
        nameRow.createSpan({ cls: "hm-tg-props-name", text: "Name" });
        nameRow.createSpan({ cls: "hm-tg-props-meta", text: "Pinned" });
      }

      const visibleMatches = allCols.filter(
        (c) => !q || c.name.toLowerCase().includes(q)
      );

      if (visibleMatches.length === 0 && q && !"name".includes(q)) {
        listEl.createDiv({
          cls: "hm-tg-props-empty",
          text: "No matching properties.",
        });
        return;
      }

      for (const col of visibleMatches) {
        const row = listEl.createEl("label", { cls: "hm-tg-props-item" });
        const cb = row.createEl("input", {
          cls: "hm-tg-props-checkbox",
          attr: { type: "checkbox" },
        });
        cb.checked = !hiddenSet.has(col.name);
        cb.addEventListener("change", () => {
          if (cb.checked) {
            hiddenSet.delete(col.name);
          } else {
            hiddenSet.add(col.name);
          }
          this.persistState();
          this.renderTableBodyOnly();
        });
        row.createSpan({ cls: "hm-tg-props-name", text: col.name });
        row.createSpan({ cls: "hm-tg-props-meta", text: String(col.count) });
      }
    };

    searchInput.addEventListener("input", () => {
      this.propsSearchQuery = searchInput.value;
      renderList();
    });

    renderList();
  }

  private renderTableBodyOnly(): void {
    const scrollEl = this.rightPaneEl?.querySelector<HTMLElement>(".hm-tg-table-scroll");
    if (!scrollEl) return;
    scrollEl.empty();

    if (!this.selectedTag) {
      scrollEl.createDiv({ cls: "hm-tg-empty", text: "Select a tag to view notes." });
      return;
    }

    const files = this.getFilesForSelectedTag();
    const columns = this.getVisibleColumns(files);

    const table = scrollEl.createEl("table", { cls: "hm-tg-table" });
    const thead = table.createEl("thead");
    const headerRow = thead.createEl("tr");

    // Name column
    const nameTh = headerRow.createEl("th", { cls: "hm-tg-th is-name" });
    const nameWrap = nameTh.createDiv({ cls: "hm-tg-th-inner" });
    const nameIcon = nameWrap.createSpan({ cls: "hm-tg-th-icon" });
    setIcon(nameIcon, "type");
    nameWrap.createSpan({ text: "Name" });

    // Property columns
    for (const col of columns) {
      const th = headerRow.createEl("th", { cls: "hm-tg-th" });
      const wrap = th.createDiv({ cls: "hm-tg-th-inner" });
      const icon = wrap.createSpan({ cls: "hm-tg-th-icon" });
      setIcon(icon, "list");
      wrap.createSpan({ text: col });
    }

    const tbody = table.createEl("tbody");

    if (files.length === 0) {
      const emptyTr = tbody.createEl("tr");
      const emptyTd = emptyTr.createEl("td", {
        cls: "hm-tg-empty-cell",
        attr: { colspan: String(columns.length + 1) },
        text: "No matching notes for this tag.",
      });
      void emptyTd;
      return;
    }

    for (const file of files) {
      const tr = tbody.createEl("tr", { cls: "hm-tg-tr" });

      const nameTd = tr.createEl("td", { cls: "hm-tg-td is-name" });
      const nameBtn = nameTd.createEl("button", {
        cls: "hm-tg-name-btn",
        attr: { type: "button", title: file.path },
      });
      const fileIcon = nameBtn.createSpan({ cls: "hm-tg-row-icon" });
      setIcon(fileIcon, "file-text");
      nameBtn.createSpan({ cls: "hm-tg-name-text", text: file.basename });
      nameBtn.addEventListener("click", () => {
        const leaf = this.app.workspace.getLeaf("tab");
        void leaf.openFile(file);
      });

      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
      for (const col of columns) {
        const td = tr.createEl("td", { cls: "hm-tg-td" });
        const rawVal: unknown = fm ? fm[col] : undefined;
        const text = this.formatCellValue(rawVal);
        if (text) {
          td.createSpan({ cls: "hm-tg-cell-text", text });
        }
      }
    }
  }

  private showFilterMenu(evt: MouseEvent): void {
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Include subtags")
        .setChecked(this.includeSubtags)
        .onClick(() => {
          this.includeSubtags = !this.includeSubtags;
          this.renderTagList();
          this.renderTableBodyOnly();
        })
    );
    menu.showAtMouseEvent(evt);
  }

  private showSortMenu(evt: MouseEvent): void {
    const options: [SortMode, string][] = [
      ["name-asc", "Name (A → Z)"],
      ["name-desc", "Name (Z → A)"],
      ["mtime-desc", "Modified (newest first)"],
      ["mtime-asc", "Modified (oldest first)"],
    ];
    const menu = new Menu();
    for (const [mode, label] of options) {
      menu.addItem((item) =>
        item
          .setTitle(label)
          .setChecked(this.sortMode === mode)
          .onClick(() => {
            this.sortMode = mode;
            this.renderTableBodyOnly();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private showMoreMenu(evt: MouseEvent): void {
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Properties")
        .setIcon("columns-3")
        .onClick(() => {
          this.togglePropsPopover();
        })
    );
    menu.addItem((item) =>
      item
        .setTitle("Refresh")
        .setIcon("refresh-cw")
        .onClick(() => {
          this.buildTagIndex();
          this.renderTagList();
          this.renderRightPane();
        })
    );
    menu.showAtMouseEvent(evt);
  }
}
