import { App, Component, Menu, TFile, setIcon } from "obsidian";

type CanvasGroupBy = "hierarchy" | "folder" | "none";

const GROUP_LABELS: Record<CanvasGroupBy, string> = {
  hierarchy: "Hierarchy",
  folder: "Folder",
  none: "None",
};

export class HeptabaseModeCanvasView extends Component {
  private app: App;
  private containerEl: HTMLElement;
  private query = "";
  private groupBy: CanvasGroupBy = "hierarchy";
  private expandedPaths = new Set<string>();
  private collapsedFolders = new Set<string>();
  private filesByPath = new Map<string, TFile>();
  private childrenMap = new Map<string, string[]>();
  private rootPaths: string[] = [];
  private loaded = false;

  private treeEl!: HTMLElement;
  private groupPillEl: HTMLButtonElement | null = null;
  private collapseAllBtnEl: HTMLButtonElement | null = null;
  private refreshTimer: number | null = null;

  constructor(app: App, containerEl: HTMLElement) {
    super();
    this.app = app;
    this.containerEl = containerEl;
  }

  async open(): Promise<void> {
    const root = this.containerEl;
    root.empty();
    root.addClass("hm-cl-root", "hm-cv-root");

    // Top search row (matches Card Library & Todo)
    const topBar = root.createDiv({ cls: "hm-cl-topbar" });
    const searchWrap = topBar.createDiv({ cls: "hm-cl-search-wrap" });
    const searchIcon = searchWrap.createSpan({ cls: "hm-cl-search-icon" });
    setIcon(searchIcon, "search");
    const searchInput = searchWrap.createEl("input", {
      cls: "hm-cl-search-input",
      attr: { type: "text", placeholder: "Search canvases..." },
    });
    searchInput.value = this.query;
    searchInput.addEventListener("input", () => {
      this.query = searchInput.value;
      this.renderTree();
    });

    // Second row: group selector & actions (matches Card Library & Todo)
    const filterBar = root.createDiv({ cls: "hm-cl-filterbar" });
    const filterLeft = filterBar.createDiv({ cls: "hm-cl-filter-group" });

    this.groupPillEl = filterLeft.createEl("button", {
      cls: "hm-cl-pill",
      attr: { type: "button", title: "Group canvases by" },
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
      attr: { type: "button", title: "Expand or collapse all" },
    });
    const collapseIcon = this.collapseAllBtnEl.createSpan({ cls: "hm-cl-pill-icon" });
    setIcon(collapseIcon, "chevrons-down-up");
    this.collapseAllBtnEl.createSpan({ text: "Expand all" });
    this.collapseAllBtnEl.addEventListener("click", () => this.toggleAll());

    const refreshBtn = filterLeft.createEl("button", {
      cls: "hm-cl-new-filter-btn",
      attr: { type: "button", title: "Refresh canvases" },
    });
    const refreshIcon = refreshBtn.createSpan({ cls: "hm-cl-pill-icon" });
    setIcon(refreshIcon, "refresh-cw");
    refreshBtn.createSpan({ text: "Refresh" });
    refreshBtn.addEventListener("click", () => {
      this.loaded = false;
      void this.reloadAndRender();
    });

    const scroll = root.createDiv({ cls: "hm-cv-scroll" });
    const doc = scroll.createDiv({ cls: "hm-cv-doc" });
    this.treeEl = doc.createDiv({ cls: "hm-cv-tree" });

    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile && file.extension === "canvas") {
          this.scheduleRefresh();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile && file.extension === "canvas") {
          this.scheduleRefresh();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (
          (file instanceof TFile && file.extension === "canvas") ||
          oldPath.toLowerCase().endsWith(".canvas")
        ) {
          this.scheduleRefresh();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile && file.extension === "canvas") {
          this.scheduleRefresh();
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
  }

  private showGroupMenu(evt: MouseEvent): void {
    const menu = new Menu();
    for (const key of ["hierarchy", "folder", "none"] as CanvasGroupBy[]) {
      menu.addItem((item) =>
        item
          .setTitle(GROUP_LABELS[key])
          .setChecked(this.groupBy === key)
          .onClick(() => {
            if (this.groupBy === key) return;
            this.groupBy = key;
            const labelEl = this.groupPillEl?.querySelector(".hm-cl-pill-label");
            if (labelEl) labelEl.textContent = `Group: ${GROUP_LABELS[this.groupBy]}`;
            this.renderTree();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private toggleAll(): void {
    if (this.groupBy === "hierarchy") {
      const parentPaths: string[] = [];
      for (const [path, children] of this.childrenMap.entries()) {
        if (children.length > 0) parentPaths.push(path);
      }
      const anyExpanded = parentPaths.some((p) => this.expandedPaths.has(p));
      if (anyExpanded) {
        this.expandedPaths.clear();
      } else {
        for (const p of parentPaths) this.expandedPaths.add(p);
      }
    } else if (this.groupBy === "folder") {
      const folders = this.getFolderKeys();
      const anyExpanded = folders.some((f) => !this.collapsedFolders.has(f));
      if (anyExpanded) {
        for (const f of folders) this.collapsedFolders.add(f);
      } else {
        this.collapsedFolders.clear();
      }
    }
    this.renderTree();
  }

  private getFolderKeys(): string[] {
    const set = new Set<string>();
    for (const file of this.filesByPath.values()) {
      const folder = file.parent?.path ?? "/";
      set.add(folder === "" ? "/" : folder);
    }
    return Array.from(set);
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.loaded = false;
      void this.reloadAndRender();
    }, 350);
  }

  private async reloadAndRender(): Promise<void> {
    await this.buildCanvasIndex();
    this.renderTree();
  }

  private async buildCanvasIndex(): Promise<void> {
    if (this.loaded) return;

    const files = this.app.vault
      .getFiles()
      .filter((f) => f.extension === "canvas")
      .sort((a, b) => a.basename.localeCompare(b.basename, "zh-CN"));

    const filesByPath = new Map<string, TFile>();
    for (const file of files) {
      filesByPath.set(file.path, file);
    }

    const childrenMap = new Map<string, string[]>();
    const hasParent = new Set<string>();

    for (const file of files) {
      const childSet = new Set<string>();
      try {
        const raw = await this.app.vault.cachedRead(file);
        const parsed = JSON.parse(raw) as {
          nodes?: { type?: string; file?: string }[];
        };
        for (const node of parsed.nodes ?? []) {
          if (node.type !== "file" || typeof node.file !== "string") continue;
          const target = filesByPath.get(node.file);
          if (!target || target.path === file.path) continue;
          childSet.add(target.path);
          hasParent.add(target.path);
        }
      } catch {
        // Ignore malformed canvas JSON
      }

      const sortedChildren = Array.from(childSet).sort((a, b) => {
        const fa = filesByPath.get(a);
        const fb = filesByPath.get(b);
        return (fa?.basename ?? a).localeCompare(fb?.basename ?? b, "zh-CN");
      });
      childrenMap.set(file.path, sortedChildren);
    }

    const roots = files
      .filter((f) => !hasParent.has(f.path))
      .map((f) => f.path);

    // Ensure isolated cycles (where every node has a parent) still appear at root
    const reachable = new Set<string>();
    const markReachable = (path: string) => {
      if (reachable.has(path)) return;
      reachable.add(path);
      for (const child of childrenMap.get(path) ?? []) {
        markReachable(child);
      }
    };
    for (const rootPath of roots) {
      markReachable(rootPath);
    }
    for (const file of files) {
      if (!reachable.has(file.path)) {
        roots.push(file.path);
        markReachable(file.path);
      }
    }

    this.filesByPath = filesByPath;
    this.childrenMap = childrenMap;
    this.rootPaths = roots;
    this.loaded = true;
  }

  private matchesSubtree(path: string, query: string, ancestors: Set<string>): boolean {
    const file = this.filesByPath.get(path);
    if (!file) return false;
    if (
      file.basename.toLowerCase().includes(query) ||
      file.path.toLowerCase().includes(query)
    ) {
      return true;
    }
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(path);
    for (const child of this.childrenMap.get(path) ?? []) {
      if (nextAncestors.has(child)) continue;
      if (this.matchesSubtree(child, query, nextAncestors)) {
        return true;
      }
    }
    return false;
  }

  private updateCollapseAllLabel(): void {
    if (!this.collapseAllBtnEl) return;
    this.collapseAllBtnEl.toggleClass("is-hidden", this.groupBy === "none");
    const labelSpan = this.collapseAllBtnEl.querySelector("span:last-child");
    if (!labelSpan) return;

    if (this.groupBy === "hierarchy") {
      let anyExpanded = false;
      for (const [path, children] of this.childrenMap.entries()) {
        if (children.length > 0 && this.expandedPaths.has(path)) {
          anyExpanded = true;
          break;
        }
      }
      labelSpan.textContent = anyExpanded ? "Collapse all" : "Expand all";
    } else if (this.groupBy === "folder") {
      const folders = this.getFolderKeys();
      const anyExpanded = folders.some((f) => !this.collapsedFolders.has(f));
      labelSpan.textContent = anyExpanded ? "Collapse all" : "Expand all";
    }
  }

  private renderTree(): void {
    if (!this.treeEl) return;
    this.treeEl.empty();
    this.updateCollapseAllLabel();

    const q = this.query.trim().toLowerCase();

    if (this.groupBy === "folder") {
      this.renderByFolder(q);
      return;
    }

    if (this.groupBy === "none") {
      this.renderFlat(q);
      return;
    }

    const visibleRoots = q
      ? this.rootPaths.filter((p) => this.matchesSubtree(p, q, new Set()))
      : this.rootPaths;

    if (visibleRoots.length === 0) {
      this.treeEl.createDiv({
        cls: "hm-mv-empty",
        text: q ? "No matching canvases." : "No canvases found.",
      });
      return;
    }

    for (const rootPath of visibleRoots) {
      this.renderNode(this.treeEl, rootPath, 0, new Set(), q);
    }
  }

  private renderFlat(query: string): void {
    const files = Array.from(this.filesByPath.values()).filter((file) => {
      if (!query) return true;
      return (
        file.basename.toLowerCase().includes(query) ||
        file.path.toLowerCase().includes(query)
      );
    });

    if (files.length === 0) {
      this.treeEl.createDiv({
        cls: "hm-mv-empty",
        text: query ? "No matching canvases." : "No canvases found.",
      });
      return;
    }

    for (const file of files) {
      const rowEl = this.treeEl.createDiv({ cls: "hm-cv-row" });
      this.renderOpenButton(rowEl, file, 0, true);
    }
  }

  private renderByFolder(query: string): void {
    const groups = new Map<string, TFile[]>();
    for (const file of this.filesByPath.values()) {
      if (
        query &&
        !file.basename.toLowerCase().includes(query) &&
        !file.path.toLowerCase().includes(query)
      ) {
        continue;
      }
      const folder = file.parent?.path && file.parent.path !== "" ? file.parent.path : "/";
      const list = groups.get(folder);
      if (list) list.push(file);
      else groups.set(folder, [file]);
    }

    if (groups.size === 0) {
      this.treeEl.createDiv({
        cls: "hm-mv-empty",
        text: query ? "No matching canvases." : "No canvases found.",
      });
      return;
    }

    const sortedKeys = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b, "zh-CN"));
    for (const folder of sortedKeys) {
      const items = groups.get(folder) ?? [];
      const isCollapsed = query ? false : this.collapsedFolders.has(folder);
      const groupEl = this.treeEl.createDiv({ cls: "hm-tv-group" });

      const headerRow = groupEl.createDiv({ cls: "hm-cv-row" });
      const toggleBtn = headerRow.createEl("button", {
        cls: `hm-cv-toggle${isCollapsed ? "" : " is-expanded"}`,
        attr: {
          type: "button",
          "aria-label": isCollapsed ? "Expand folder" : "Collapse folder",
          "aria-expanded": isCollapsed ? "false" : "true",
        },
      });
      setIcon(toggleBtn, "chevron-right");

      const headerBtn = headerRow.createEl("button", {
        cls: "hm-cv-open-btn is-group-header",
        attr: { type: "button", title: folder },
      });
      const iconEl = headerBtn.createSpan({ cls: "hm-cv-row-icon" });
      setIcon(iconEl, "folder");
      headerBtn.createSpan({
        cls: "hm-cv-row-title",
        text: folder === "/" ? "Root" : folder,
      });
      headerBtn.createSpan({ cls: "hm-cv-child-count", text: String(items.length) });

      const toggleFolder = () => {
        if (this.collapsedFolders.has(folder)) {
          this.collapsedFolders.delete(folder);
        } else {
          this.collapsedFolders.add(folder);
        }
        this.renderTree();
      };
      toggleBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        toggleFolder();
      });
      headerBtn.addEventListener("click", toggleFolder);

      if (isCollapsed) continue;

      const childrenEl = groupEl.createDiv({ cls: "hm-cv-children" });
      for (const file of items) {
        const rowEl = childrenEl.createDiv({ cls: "hm-cv-row" });
        rowEl.addClass("is-folder-child");
        this.renderOpenButton(rowEl, file, 0, false);
      }
    }
  }

  private renderNode(
    container: HTMLElement,
    path: string,
    depth: number,
    ancestors: Set<string>,
    query: string
  ): void {
    const file = this.filesByPath.get(path);
    if (!file) return;

    const nextAncestors = new Set(ancestors);
    nextAncestors.add(path);

    const allChildren = (this.childrenMap.get(path) ?? []).filter(
      (child) => !nextAncestors.has(child)
    );
    const visibleChildren = query
      ? allChildren.filter((child) => this.matchesSubtree(child, query, nextAncestors))
      : allChildren;

    const hasChildren = allChildren.length > 0;
    const isExpanded =
      hasChildren &&
      (query ? visibleChildren.length > 0 : this.expandedPaths.has(path));

    const nodeEl = container.createDiv({ cls: "hm-cv-node" });
    const rowEl = nodeEl.createDiv({ cls: "hm-cv-row" });
    rowEl.setCssProps({ "--hm-cv-indent": `${depth * 22}px` });

    if (hasChildren) {
      const toggleBtn = rowEl.createEl("button", {
        cls: `hm-cv-toggle${isExpanded ? " is-expanded" : ""}`,
        attr: {
          type: "button",
          "aria-label": isExpanded ? "Collapse" : "Expand",
          "aria-expanded": isExpanded ? "true" : "false",
        },
      });
      setIcon(toggleBtn, "chevron-right");
      toggleBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        if (this.expandedPaths.has(path)) {
          this.expandedPaths.delete(path);
        } else {
          this.expandedPaths.add(path);
        }
        this.renderTree();
      });
    } else {
      rowEl.createSpan({ cls: "hm-cv-toggle-spacer" });
    }

    this.renderOpenButton(rowEl, file, allChildren.length, true);

    if (isExpanded && visibleChildren.length > 0) {
      const childrenEl = nodeEl.createDiv({ cls: "hm-cv-children" });
      for (const childPath of visibleChildren) {
        this.renderNode(childrenEl, childPath, depth + 1, nextAncestors, query);
      }
    }
  }

  private renderOpenButton(
    rowEl: HTMLElement,
    file: TFile,
    childCount: number,
    showFolder: boolean
  ): void {
    const openBtn = rowEl.createEl("button", {
      cls: "hm-cv-open-btn",
      attr: { type: "button", title: file.path },
    });
    const iconEl = openBtn.createSpan({ cls: "hm-cv-row-icon" });
    setIcon(iconEl, "map");
    openBtn.createSpan({ cls: "hm-cv-row-title", text: file.basename });

    if (childCount > 0) {
      openBtn.createSpan({
        cls: "hm-cv-child-count",
        text: String(childCount),
      });
    }

    if (showFolder) {
      const folderPath = file.parent?.path ?? "";
      if (folderPath && folderPath !== "/") {
        openBtn.createSpan({ cls: "hm-cv-row-folder", text: folderPath });
      }
    }

    openBtn.addEventListener("click", () => {
      void this.openCanvasFile(file);
    });
  }

  private async openCanvasFile(file: TFile): Promise<void> {
    const existingLeaf = this.app.workspace.getLeavesOfType("canvas").find((leaf) => {
      const state = leaf.getViewState()?.state as { file?: unknown } | undefined;
      return state?.file === file.path;
    });

    if (existingLeaf) {
      await this.app.workspace.revealLeaf(existingLeaf);
      return;
    }

    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file);
  }
}
