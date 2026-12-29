import { FileView, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import {
  DEFAULT_SETTINGS,
  HeptabaseModeSettings,
  SidebarTab,
  TabGroupItem,
  VIEW_TYPE_HEPTABASE_MODE,
  VIEW_TYPE_HEPTABASE_MODE_CANVAS,
  VIEW_TYPE_HEPTABASE_MODE_JOURNAL,
  VIEW_TYPE_HEPTABASE_MODE_LIBRARY,
  VIEW_TYPE_HEPTABASE_MODE_MAIN,
  VIEW_TYPE_HEPTABASE_MODE_RIGHT,
  VIEW_TYPE_HEPTABASE_MODE_TAGS,
  VIEW_TYPE_HEPTABASE_MODE_TODO,
} from "./types";
import { HeptabaseModeSettingTab } from "./settings";
import {
  createTabFolder,
  createTabGroup,
  ensureValidTabGroups,
  getActiveTabGroup,
  removeFileAcrossTabGroups,
  renameFileAcrossTabGroups,
  reorderArrayById,
  upsertFileInGroup,
  upsertTagInGroup,
} from "./tab-groups";
import {
  HeptabaseModeSidebarView,
  SidebarTabGroupActions,
} from "./views/sidebar-view";
import { HeptabaseModeMainView } from "./views/main-view";
import { HeptabaseModeRightView } from "./views/right-view";

const TASK_REGEX = /^\s*[-*+]\s+\[ \]\s+.+/gm;
const TAB_GROUPS_BODY_CLASS = "hm-tab-groups-enabled";

export default class HeptabaseModePlugin extends Plugin {
  settings: HeptabaseModeSettings = { ...DEFAULT_SETTINGS };
  private openTaskCount = 0;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new HeptabaseModeSettingTab(this.app, this));

    this.registerView(
      VIEW_TYPE_HEPTABASE_MODE,
      (leaf: WorkspaceLeaf) =>
        new HeptabaseModeSidebarView(
          leaf,
          (tab) => {
            void this.openTabView(tab);
          },
          this.createSidebarTabGroupActions()
        )
    );

    this.registerView(
      VIEW_TYPE_HEPTABASE_MODE_MAIN,
      (leaf: WorkspaceLeaf) =>
        new HeptabaseModeMainView(leaf, {
          onOpenTaskCountChange: (count) => {
            this.openTaskCount = count;
            this.syncSidebarBadge();
          },
          onActiveTabChange: (tab) => {
            this.setSidebarActiveTab(tab);
          },
          onAddTagToTabGroup: (fullTag) => {
            if (!this.settings.enableTabGroups) return;
            void this.addTagToActiveTabGroup(fullTag);
          },
          getSettings: () => this.settings,
        })
    );

    this.registerView(
      VIEW_TYPE_HEPTABASE_MODE_RIGHT,
      (leaf: WorkspaceLeaf) =>
        new HeptabaseModeRightView(leaf, () => this.settings)
    );

    this.addRibbonIcon("layers", "Open Heptabase Mode", () => {
      void this.activateSidebar();
    });

    this.addCommand({
      id: "open-heptabase-mode-sidebar",
      name: "Open Heptabase Mode Sidebar",
      callback: () => void this.activateSidebar(),
    });

    this.addCommand({
      id: "open-heptabase-mode-right",
      name: "Open Heptabase Mode Right Sidebar",
      callback: () => void this.activateRightSidebar(true),
    });

    this.addCommand({
      id: "open-current-note-in-right",
      name: "Open Current Note in Right Sidebar",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!(file instanceof TFile) || file.extension !== "md") return false;
        if (!checking) {
          void this.openInRightSidebar(file);
        }
        return true;
      },
    });

    this.addCommand({
      id: "open-heptabase-mode-journal",
      name: "Open Heptabase Mode Journal",
      callback: () => void this.openJournalView(),
    });

    this.addCommand({
      id: "open-heptabase-mode-todo",
      name: "Open Heptabase Mode Todo",
      callback: () => void this.openMainView("todo"),
    });

    this.addCommand({
      id: "open-heptabase-mode-library",
      name: "Open Heptabase Mode Card Library",
      callback: () => void this.openMainView("library"),
    });

    this.addCommand({
      id: "open-heptabase-mode-canvas",
      name: "Open Heptabase Mode Canvas",
      callback: () => void this.openMainView("canvas"),
    });

    this.addCommand({
      id: "open-heptabase-mode-tags",
      name: "Open Heptabase Mode Tags",
      callback: () => void this.openMainView("tags"),
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile)) return;
        if (file.extension === "md") {
          menu.addItem((item) =>
            item
              .setTitle("Open in Heptabase Mode Right Sidebar")
              .setIcon("panel-right")
              .onClick(() => {
                void this.openInRightSidebar(file);
              })
          );
        }
        if (this.settings.enableTabGroups) {
          menu.addItem((item) =>
            item
              .setTitle("Add to Tab Group")
              .setIcon("plus-circle")
              .onClick(() => {
                void this.syncFileToActiveTabGroup(file, false);
              })
          );
        }
      })
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        this.handleActiveLeafChange(leaf);
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (!this.settings.enableTabGroups || !(file instanceof TFile)) return;
        const activeLeaf = this.app.workspace.getMostRecentLeaf();
        if (
          activeLeaf &&
          activeLeaf.getRoot() === this.app.workspace.rootSplit &&
          !(activeLeaf.view instanceof HeptabaseModeMainView)
        ) {
          void this.syncFileToActiveTabGroup(file, true);
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFile)) return;
        if (renameFileAcrossTabGroups(this.settings, oldPath, file)) {
          void this.saveSettings().then(() => this.refreshSidebarTabGroups());
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (removeFileAcrossTabGroups(this.settings, file.path)) {
          void this.saveSettings().then(() => this.refreshSidebarTabGroups());
        }
      })
    );

    this.applyTabGroupsBodyClass();

    this.app.workspace.onLayoutReady(() => {
      if (this.settings.autoOpenLeftSidebar) {
        void this.activateSidebar(false).then(() => {
          this.handleActiveLeafChange(this.app.workspace.getMostRecentLeaf());
        });
      }
      if (this.settings.autoOpenRightSidebar) {
        void this.activateRightSidebar(false);
      }
      void this.computeInitialOpenTaskCount();
    });
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign(
      {},
      DEFAULT_SETTINGS,
      await this.loadData()
    );
    ensureValidTabGroups(this.settings);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  applyTabGroupsEnabledState(): void {
    this.applyTabGroupsBodyClass();
    this.refreshSidebarTabGroups();
    if (this.settings.enableTabGroups) {
      this.handleActiveLeafChange(this.app.workspace.getMostRecentLeaf());
    }
  }

  onunload(): void {
    document.body.removeClass(TAB_GROUPS_BODY_CLASS);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_HEPTABASE_MODE);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_MAIN);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_JOURNAL);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_TODO);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_LIBRARY);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_CANVAS);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_RIGHT);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_TAGS);
  }

  async activateSidebar(reveal = true): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_HEPTABASE_MODE)[0];

    if (!leaf) {
      const leftLeaf = workspace.getLeftLeaf(false);
      if (!leftLeaf) return;
      leaf = leftLeaf;
      await leaf.setViewState({
        type: VIEW_TYPE_HEPTABASE_MODE,
        active: true,
      });
    }

    if (reveal) {
      await workspace.revealLeaf(leaf);
    }
    this.syncSidebarBadge();
    this.refreshSidebarTabGroups();
  }

  async activateRightSidebar(reveal = true): Promise<WorkspaceLeaf | null> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_RIGHT)[0];

    if (!leaf) {
      const rightLeaf = workspace.getRightLeaf(false);
      if (!rightLeaf) return null;
      leaf = rightLeaf;
      await leaf.setViewState({
        type: VIEW_TYPE_HEPTABASE_MODE_RIGHT,
        active: reveal,
      });
    }

    if (reveal) {
      await workspace.revealLeaf(leaf);
    }
    return leaf;
  }

  async openInRightSidebar(file: TFile): Promise<void> {
    const leaf = await this.activateRightSidebar(true);
    if (leaf?.view instanceof HeptabaseModeRightView) {
      await leaf.view.openNote(file);
    }
  }

  private async openTabView(tab: SidebarTab): Promise<void> {
    await this.openMainView(tab);
  }

  async openJournalView(date?: Date): Promise<void> {
    const leaf = await this.openMainView("journal");
    if (date && leaf?.view instanceof HeptabaseModeMainView) {
      await leaf.view.selectJournalDate(date);
    }
  }

  async openMainView(tab: SidebarTab): Promise<WorkspaceLeaf | null> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_HEPTABASE_MODE_MAIN)[0];

    if (!leaf) {
      const recentLeaf = workspace.getMostRecentLeaf();
      if (
        recentLeaf &&
        recentLeaf.getRoot() === workspace.rootSplit &&
        recentLeaf.view.getViewType() === "empty"
      ) {
        leaf = recentLeaf;
      } else {
        leaf = workspace.getLeaf("tab");
      }

      await leaf.setViewState({
        type: VIEW_TYPE_HEPTABASE_MODE_MAIN,
        active: true,
        state: { activeTab: tab },
      });
    } else if (leaf.view instanceof HeptabaseModeMainView) {
      await leaf.view.selectTab(tab);
    }

    await workspace.revealLeaf(leaf);
    this.setSidebarActiveTab(tab);
    return leaf;
  }

  private applyTabGroupsBodyClass(): void {
    document.body.toggleClass(TAB_GROUPS_BODY_CLASS, this.settings.enableTabGroups);
  }

  private getSidebarView(): HeptabaseModeSidebarView | null {
    const sidebarLeaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_HEPTABASE_MODE)[0];
    if (sidebarLeaf?.view instanceof HeptabaseModeSidebarView) {
      return sidebarLeaf.view;
    }
    return null;
  }

  private setSidebarActiveTab(tab: SidebarTab | null): void {
    this.getSidebarView()?.setActiveTab(tab);
  }

  private refreshSidebarTabGroups(): void {
    this.getSidebarView()?.refreshTabGroups();
  }

  private syncSidebarBadge(): void {
    this.getSidebarView()?.setTodoCount(this.openTaskCount);
  }

  private getFileFromLeaf(leaf: WorkspaceLeaf | null): TFile | null {
    if (!leaf) return null;
    if (leaf.view instanceof FileView && leaf.view.file instanceof TFile) {
      return leaf.view.file;
    }
    const maybeFile = (leaf.view as { file?: unknown }).file;
    if (maybeFile instanceof TFile) return maybeFile;
    const state = leaf.getViewState().state as { file?: unknown } | undefined;
    if (typeof state?.file === "string") {
      const abstract = this.app.vault.getAbstractFileByPath(state.file);
      if (abstract instanceof TFile) return abstract;
    }
    return null;
  }

  private handleActiveLeafChange(leaf: WorkspaceLeaf | null): void {
    if (!leaf) return;

    if (leaf.view instanceof HeptabaseModeMainView) {
      this.setSidebarActiveTab(leaf.view.getActiveTab());
      return;
    }

    if (!this.settings.enableTabGroups) return;
    if (leaf.getRoot() !== this.app.workspace.rootSplit) return;

    const file = this.getFileFromLeaf(leaf);
    if (file) {
      void this.syncFileToActiveTabGroup(file, true);
    }
  }

  private async syncFileToActiveTabGroup(
    file: TFile,
    markActive: boolean
  ): Promise<void> {
    const group = getActiveTabGroup(this.settings);
    const { added } = upsertFileInGroup(group, file);
    if (added) {
      await this.saveSettings();
      this.refreshSidebarTabGroups();
    }
    if (markActive) {
      this.getSidebarView()?.setActiveTabItem({ kind: "file", target: file.path });
    }
  }

  private async addTagToActiveTabGroup(fullTag: string): Promise<void> {
    const group = getActiveTabGroup(this.settings);
    const { added } = upsertTagInGroup(group, fullTag);
    if (added) {
      await this.saveSettings();
      this.refreshSidebarTabGroups();
    }
  }

  private async openTabGroupItem(item: TabGroupItem): Promise<void> {
    if (item.kind === "tag") {
      const leaf = await this.openMainView("tags");
      if (leaf?.view instanceof HeptabaseModeMainView) {
        await leaf.view.selectTag(item.target);
      }
      this.getSidebarView()?.setActiveTabItem({ kind: "tag", target: item.target });
      return;
    }

    const file = this.app.vault.getAbstractFileByPath(item.target);
    if (!(file instanceof TFile)) {
      new Notice(`File not found: ${item.target}`);
      return;
    }

    const { workspace } = this.app;
    let existingLeaf: WorkspaceLeaf | null = null;
    let reusableLeaf: WorkspaceLeaf | null = null;

    workspace.iterateRootLeaves((leaf) => {
      if (leaf.view instanceof HeptabaseModeMainView) return;
      const leafFile = this.getFileFromLeaf(leaf);
      if (!existingLeaf && leafFile?.path === file.path) {
        existingLeaf = leaf;
      }
      if (!reusableLeaf && !leaf.getViewState().pinned) {
        reusableLeaf = leaf;
      }
    });

    if (existingLeaf) {
      workspace.setActiveLeaf(existingLeaf, { focus: true });
      await workspace.revealLeaf(existingLeaf);
      this.getSidebarView()?.setActiveTabItem({ kind: "file", target: file.path });
      return;
    }

    const recentLeaf = workspace.getMostRecentLeaf();
    let targetLeaf: WorkspaceLeaf | null = null;
    if (
      recentLeaf &&
      recentLeaf.getRoot() === workspace.rootSplit &&
      !(recentLeaf.view instanceof HeptabaseModeMainView) &&
      !recentLeaf.getViewState().pinned
    ) {
      targetLeaf = recentLeaf;
    } else if (reusableLeaf) {
      targetLeaf = reusableLeaf;
    } else {
      targetLeaf = workspace.getLeaf("tab");
    }

    await targetLeaf.openFile(file);
    workspace.setActiveLeaf(targetLeaf, { focus: true });
    this.getSidebarView()?.setActiveTabItem({ kind: "file", target: file.path });
  }

  private createSidebarTabGroupActions(): SidebarTabGroupActions {
    return {
      getSettings: () => this.settings,

      onSelectTabItem: (item) => {
        void this.openTabGroupItem(item);
      },

      onCloseTabItem: (itemId) => {
        const group = getActiveTabGroup(this.settings);
        const idx = group.items.findIndex((x) => x.id === itemId);
        if (idx === -1) return;
        const [removed] = group.items.splice(idx, 1);
        void this.saveSettings().then(() => {
          this.refreshSidebarTabGroups();
          if (removed.kind !== "tag") {
            const activeLeaf = this.app.workspace.getMostRecentLeaf();
            const activeFile = this.getFileFromLeaf(activeLeaf);
            if (activeFile?.path === removed.target) {
              const fallback = group.items[idx] ?? group.items[idx - 1];
              if (fallback) {
                void this.openTabGroupItem(fallback);
              }
            }
          }
        });
      },

      onTogglePinTabItem: (itemId) => {
        const group = getActiveTabGroup(this.settings);
        const item = group.items.find((x) => x.id === itemId);
        if (!item) return;
        item.pinned = !item.pinned;
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onMoveTabItemToFolder: (itemId, folderId) => {
        const group = getActiveTabGroup(this.settings);
        const item = group.items.find((x) => x.id === itemId);
        if (!item) return;
        item.folderId = folderId;
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onMoveTabItemToGroup: (itemId, targetGroupId) => {
        const sourceGroup = getActiveTabGroup(this.settings);
        const targetGroup = this.settings.tabGroups.find((g) => g.id === targetGroupId);
        if (!targetGroup || sourceGroup.id === targetGroup.id) return;
        const idx = sourceGroup.items.findIndex((x) => x.id === itemId);
        if (idx === -1) return;
        const [moved] = sourceGroup.items.splice(idx, 1);
        moved.folderId = null;
        const exists = targetGroup.items.some(
          (x) => x.kind === moved.kind && x.target === moved.target
        );
        if (!exists) {
          targetGroup.items.push(moved);
        }
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onReorderTabItem: (sourceId, targetId, placeAfter, targetFolderId) => {
        const group = getActiveTabGroup(this.settings);
        const sourceItem = group.items.find((x) => x.id === sourceId);
        if (!sourceItem) return;
        sourceItem.folderId = targetFolderId;
        reorderArrayById(group.items, sourceId, targetId, placeAfter);
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onOpenFileInRightSidebar: (file) => {
        void this.openInRightSidebar(file);
      },

      onSwitchGroup: (groupId) => {
        if (!this.settings.tabGroups.some((g) => g.id === groupId)) return;
        this.settings.activeTabGroupId = groupId;
        void this.saveSettings().then(() => {
          this.refreshSidebarTabGroups();
          const group = getActiveTabGroup(this.settings);
          if (group.items.length > 0) {
            void this.openTabGroupItem(group.items[0]);
          }
        });
      },

      onCreateGroup: (name) => {
        const created = createTabGroup(name);
        this.settings.tabGroups.push(created);
        this.settings.activeTabGroupId = created.id;
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onRenameGroup: (groupId, name) => {
        const group = this.settings.tabGroups.find((g) => g.id === groupId);
        if (!group) return;
        group.name = name;
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onDeleteGroup: (groupId) => {
        if (this.settings.tabGroups.length <= 1) return;
        this.settings.tabGroups = this.settings.tabGroups.filter(
          (g) => g.id !== groupId
        );
        ensureValidTabGroups(this.settings);
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onReorderGroups: (sourceId, targetId, placeAfter) => {
        if (reorderArrayById(this.settings.tabGroups, sourceId, targetId, placeAfter)) {
          void this.saveSettings().then(() => this.refreshSidebarTabGroups());
        }
      },

      onClearUnpinnedTabs: (groupId) => {
        const group = this.settings.tabGroups.find((g) => g.id === groupId);
        if (!group) return;
        group.items = group.items.filter((item) => item.pinned);
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onCreateFolder: (groupId, name) => {
        const group = this.settings.tabGroups.find((g) => g.id === groupId);
        if (!group) return;
        group.folders.push(createTabFolder(name));
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onRenameFolder: (groupId, folderId, name) => {
        const group = this.settings.tabGroups.find((g) => g.id === groupId);
        const folder = group?.folders.find((f) => f.id === folderId);
        if (!folder) return;
        folder.name = name;
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onDeleteFolder: (groupId, folderId) => {
        const group = this.settings.tabGroups.find((g) => g.id === groupId);
        if (!group) return;
        group.folders = group.folders.filter((f) => f.id !== folderId);
        for (const item of group.items) {
          if (item.folderId === folderId) {
            item.folderId = null;
          }
        }
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },

      onToggleFolderCollapsed: (groupId, folderId) => {
        const group = this.settings.tabGroups.find((g) => g.id === groupId);
        const folder = group?.folders.find((f) => f.id === folderId);
        if (!folder) return;
        folder.collapsed = !folder.collapsed;
        void this.saveSettings().then(() => this.refreshSidebarTabGroups());
      },
    };
  }

  private async computeInitialOpenTaskCount(): Promise<void> {
    let count = 0;
    const files: TFile[] = this.app.vault.getMarkdownFiles();
    for (const file of files) {
      const content = await this.app.vault.cachedRead(file);
      if (!content.includes("[ ]")) continue;
      const matches = content.match(TASK_REGEX);
      if (matches) count += matches.length;
    }
    this.openTaskCount = count;
    this.syncSidebarBadge();
  }
}
