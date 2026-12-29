import { ItemView, Menu, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import {
  HeptabaseModeSettings,
  SidebarTab,
  TabFolder,
  TabGroup,
  TabGroupItem,
  VIEW_TYPE_HEPTABASE_MODE,
} from "../types";
import {
  TextPromptModal,
  getActiveTabGroup,
} from "../tab-groups";

export interface SidebarTabGroupActions {
  getSettings: () => HeptabaseModeSettings;
  onSelectTabItem: (item: TabGroupItem) => void;
  onCloseTabItem: (itemId: string) => void;
  onTogglePinTabItem: (itemId: string) => void;
  onMoveTabItemToFolder: (itemId: string, folderId: string | null) => void;
  onMoveTabItemToGroup: (itemId: string, targetGroupId: string) => void;
  onReorderTabItem: (
    sourceId: string,
    targetId: string,
    placeAfter: boolean,
    targetFolderId: string | null
  ) => void;
  onOpenFileInRightSidebar: (file: TFile) => void;
  onSwitchGroup: (groupId: string) => void;
  onCreateGroup: (name: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onReorderGroups: (sourceId: string, targetId: string, placeAfter: boolean) => void;
  onClearUnpinnedTabs: (groupId: string) => void;
  onCreateFolder: (groupId: string, name: string) => void;
  onRenameFolder: (groupId: string, folderId: string, name: string) => void;
  onDeleteFolder: (groupId: string, folderId: string) => void;
  onToggleFolderCollapsed: (groupId: string, folderId: string) => void;
}

export class HeptabaseModeSidebarView extends ItemView {
  private activeTab: SidebarTab | null = null;
  private activeTabItemTarget: { kind: "file" | "tag"; target: string } | null = null;
  private navButtons = new Map<SidebarTab, HTMLButtonElement>();
  private todoBadgeEl: HTMLElement | null = null;
  private tabGroupSectionEl: HTMLElement | null = null;
  private groupPopoverEl: HTMLElement | null = null;
  private onSelectTab: (tab: SidebarTab) => void;
  private tabGroupActions?: SidebarTabGroupActions;
  private draggedTabId: string | null = null;
  private draggedGroupId: string | null = null;

  private outsideClickHandler = (evt: MouseEvent) => {
    if (!this.groupPopoverEl) return;
    const target = evt.target as Node | null;
    if (
      target &&
      !this.groupPopoverEl.contains(target) &&
      !(target instanceof Element && target.closest(".hm-tabg-switcher-trigger"))
    ) {
      this.closeGroupPopover();
    }
  };

  private keydownHandler = (evt: KeyboardEvent) => {
    if (evt.key === "Escape" && this.groupPopoverEl) {
      this.closeGroupPopover();
    }
  };

  constructor(
    leaf: WorkspaceLeaf,
    onSelectTab: (tab: SidebarTab) => void,
    tabGroupActions?: SidebarTabGroupActions
  ) {
    super(leaf);
    this.onSelectTab = onSelectTab;
    this.tabGroupActions = tabGroupActions;
  }

  getViewType(): string {
    return VIEW_TYPE_HEPTABASE_MODE;
  }

  getDisplayText(): string {
    return "Heptabase Mode";
  }

  getIcon(): string {
    return "layers";
  }

  async onOpen(): Promise<void> {
    const root = this.containerEl.children[1] as HTMLElement;
    root.empty();
    root.addClass("hm-sidebar-root");

    const navEl = root.createDiv({ cls: "hm-nav is-rail-only" });
    this.createNavButton(navEl, "journal", "Journal", "calendar-days");
    this.createNavButton(navEl, "todo", "Todo", "check-square", true);
    this.createNavButton(navEl, "library", "Card Library", "library");
    this.createNavButton(navEl, "canvas", "Canvas", "map");
    this.createNavButton(navEl, "tags", "Tags", "hash");

    this.tabGroupSectionEl = root.createDiv({ cls: "hm-tabg-section" });

    document.addEventListener("mousedown", this.outsideClickHandler);
    document.addEventListener("keydown", this.keydownHandler);

    this.updateNavActiveState();
    this.renderTabGroupSection();
  }

  async onClose(): Promise<void> {
    this.closeGroupPopover();
    document.removeEventListener("mousedown", this.outsideClickHandler);
    document.removeEventListener("keydown", this.keydownHandler);
  }

  setActiveTab(tab: SidebarTab | null): void {
    this.activeTab = tab;
    if (tab !== null) {
      this.activeTabItemTarget = null;
    }
    this.updateNavActiveState();
    this.updateActiveTabItemStyles();
  }

  setActiveTabItem(active: { kind: "file" | "tag"; target: string } | null): void {
    this.activeTabItemTarget = active;
    if (active !== null) {
      this.activeTab = null;
      this.updateNavActiveState();
    }
    this.updateActiveTabItemStyles();
  }

  setTodoCount(count: number): void {
    if (!this.todoBadgeEl) return;
    if (count > 0) {
      this.todoBadgeEl.setText(count > 99 ? "99+" : String(count));
      this.todoBadgeEl.removeClass("is-hidden");
    } else {
      this.todoBadgeEl.addClass("is-hidden");
    }
  }

  refreshTabGroups(): void {
    this.closeGroupPopover();
    this.renderTabGroupSection();
  }

  private createNavButton(
    parent: HTMLElement,
    tab: SidebarTab,
    label: string,
    icon: string,
    withBadge = false
  ): void {
    const btn = parent.createEl("button", {
      cls: "hm-nav-item",
      attr: { type: "button", "aria-label": label },
    });

    const iconEl = btn.createSpan({ cls: "hm-nav-icon" });
    setIcon(iconEl, icon);
    btn.createSpan({ cls: "hm-nav-label", text: label });

    if (withBadge) {
      this.todoBadgeEl = btn.createSpan({ cls: "hm-nav-badge is-hidden" });
    }

    btn.addEventListener("click", () => {
      this.setActiveTab(tab);
      this.onSelectTab(tab);
    });
    this.navButtons.set(tab, btn);
  }

  private updateNavActiveState(): void {
    for (const [tab, btn] of this.navButtons.entries()) {
      btn.toggleClass("is-active", tab === this.activeTab);
    }
  }

  private renderTabGroupSection(): void {
    if (!this.tabGroupSectionEl) return;
    this.tabGroupSectionEl.empty();

    const actions = this.tabGroupActions;
    if (!actions) {
      this.tabGroupSectionEl.addClass("is-hidden");
      return;
    }

    const settings = actions.getSettings();
    if (!settings.enableTabGroups) {
      this.tabGroupSectionEl.addClass("is-hidden");
      return;
    }

    this.tabGroupSectionEl.removeClass("is-hidden");
    const activeGroup = getActiveTabGroup(settings);

    // Header row: Group name | ... | chevron-down
    const headerEl = this.tabGroupSectionEl.createDiv({ cls: "hm-tabg-header" });

    const titleBtn = headerEl.createEl("button", {
      cls: "hm-tabg-group-title",
      text: activeGroup.name,
      attr: { type: "button", title: "Click to rename tab group" },
    });
    titleBtn.addEventListener("click", () => {
      this.closeGroupPopover();
      this.startInlineRenameGroup(headerEl, titleBtn, activeGroup);
    });

    const headerActions = headerEl.createDiv({ cls: "hm-tabg-header-actions" });

    const moreBtn = headerActions.createEl("button", {
      cls: "hm-tabg-icon-btn",
      attr: { type: "button", "aria-label": "Tab group options", title: "Tab group options" },
    });
    setIcon(moreBtn, "more-horizontal");
    moreBtn.addEventListener("click", (evt) => {
      this.closeGroupPopover();
      this.showGroupMoreMenu(evt, activeGroup, settings.tabGroups.length);
    });

    const chevronBtn = headerActions.createEl("button", {
      cls: "hm-tabg-icon-btn hm-tabg-switcher-trigger",
      attr: { type: "button", "aria-label": "Switch tab group", title: "Switch tab group" },
    });
    setIcon(chevronBtn, "chevron-down");
    chevronBtn.addEventListener("click", () => {
      this.toggleGroupPopover(chevronBtn);
    });

    // Scrollable list container
    const listEl = this.tabGroupSectionEl.createDiv({ cls: "hm-tabg-list" });

    // Allow dropping a folder item onto the root list background to un-nest it
    listEl.addEventListener("dragover", (evt) => {
      if (!this.draggedTabId) return;
      if ((evt.target as HTMLElement) === listEl) {
        evt.preventDefault();
        listEl.addClass("is-drop-root");
      }
    });
    listEl.addEventListener("dragleave", () => {
      listEl.removeClass("is-drop-root");
    });
    listEl.addEventListener("drop", (evt) => {
      listEl.removeClass("is-drop-root");
      if (!this.draggedTabId) return;
      if ((evt.target as HTMLElement) === listEl) {
        evt.preventDefault();
        actions.onMoveTabItemToFolder(this.draggedTabId, null);
        this.draggedTabId = null;
      }
    });

    const rootItems = activeGroup.items.filter((item) => !item.folderId);
    for (const item of rootItems) {
      this.renderTabItemRow(listEl, activeGroup, item, false);
    }

    for (const folder of activeGroup.folders) {
      this.renderFolderSection(listEl, activeGroup, folder);
    }

    if (activeGroup.items.length === 0 && activeGroup.folders.length === 0) {
      listEl.createDiv({
        cls: "hm-tabg-empty",
        text: "Open a note or canvas to add it here.",
      });
    }
  }

  private startInlineRenameGroup(
    headerEl: HTMLElement,
    titleBtn: HTMLButtonElement,
    group: TabGroup
  ): void {
    const actions = this.tabGroupActions;
    if (!actions) return;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "hm-tabg-group-title-input";
    input.value = group.name;

    let finished = false;
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      const next = input.value.trim();
      if (commit && next && next !== group.name) {
        actions.onRenameGroup(group.id, next);
      } else {
        input.replaceWith(titleBtn);
      }
    };

    input.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter") {
        evt.preventDefault();
        finish(true);
      } else if (evt.key === "Escape") {
        evt.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));

    titleBtn.replaceWith(input);
    input.focus();
    input.select();
  }

  private renderFolderSection(
    parent: HTMLElement,
    group: TabGroup,
    folder: TabFolder
  ): void {
    const actions = this.tabGroupActions;
    if (!actions) return;

    const folderWrap = parent.createDiv({ cls: "hm-tabg-folder-wrap" });
    const folderRow = folderWrap.createDiv({ cls: "hm-tabg-folder-row" });

    const iconEl = folderRow.createSpan({ cls: "hm-tabg-folder-icon" });
    setIcon(iconEl, folder.collapsed ? "folder" : "folder-open");

    folderRow.createSpan({ cls: "hm-tabg-folder-name", text: folder.name });

    const moreBtn = folderRow.createEl("button", {
      cls: "hm-tabg-row-action",
      attr: { type: "button", "aria-label": "Folder options", title: "Folder options" },
    });
    setIcon(moreBtn, "more-horizontal");
    moreBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.showFolderMenu(evt, group, folder);
    });

    folderRow.addEventListener("click", () => {
      actions.onToggleFolderCollapsed(group.id, folder.id);
    });

    folderRow.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      this.showFolderMenu(evt, group, folder);
    });

    // Drop target: drag tab item onto folder to move inside
    folderRow.addEventListener("dragover", (evt) => {
      if (!this.draggedTabId) return;
      evt.preventDefault();
      folderRow.addClass("is-drop-target");
    });
    folderRow.addEventListener("dragleave", () => {
      folderRow.removeClass("is-drop-target");
    });
    folderRow.addEventListener("drop", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      folderRow.removeClass("is-drop-target");
      if (this.draggedTabId) {
        actions.onMoveTabItemToFolder(this.draggedTabId, folder.id);
        this.draggedTabId = null;
      }
    });

    if (!folder.collapsed) {
      const childrenEl = folderWrap.createDiv({ cls: "hm-tabg-folder-children" });
      const folderItems = group.items.filter((item) => item.folderId === folder.id);
      for (const item of folderItems) {
        this.renderTabItemRow(childrenEl, group, item, true);
      }
    }
  }

  private renderTabItemRow(
    parent: HTMLElement,
    group: TabGroup,
    item: TabGroupItem,
    isNested: boolean
  ): void {
    const actions = this.tabGroupActions;
    if (!actions) return;

    const isActive = this.isItemActive(item);
    const row = parent.createDiv({
      cls: `hm-tabg-item${isActive ? " is-active" : ""}${isNested ? " is-nested" : ""}`,
      attr: {
        draggable: "true",
        "data-tab-kind": item.kind,
        "data-tab-target": item.target,
        title: item.kind === "tag" ? `#${item.target}` : item.target,
      },
    });

    const iconEl = row.createSpan({ cls: `hm-tabg-item-icon is-kind-${item.kind}` });
    setIcon(iconEl, this.getIconForTabItem(item));

    row.createSpan({
      cls: "hm-tabg-item-title",
      text: item.title,
    });

    if (item.pinned) {
      const pinEl = row.createSpan({ cls: "hm-tabg-pin-indicator", attr: { title: "Pinned" } });
      setIcon(pinEl, "pin");
    }

    const closeBtn = row.createEl("button", {
      cls: "hm-tabg-row-action hm-tabg-close-btn",
      attr: { type: "button", "aria-label": "Close tab", title: "Close tab" },
    });
    setIcon(closeBtn, "x");
    closeBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      actions.onCloseTabItem(item.id);
    });

    row.addEventListener("click", () => {
      actions.onSelectTabItem(item);
    });

    row.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      this.showTabItemMenu(evt, group, item);
    });

    // Drag and drop reordering
    row.addEventListener("dragstart", (evt) => {
      this.draggedTabId = item.id;
      row.addClass("is-dragging");
      evt.dataTransfer?.setData("text/plain", item.id);
      if (evt.dataTransfer) evt.dataTransfer.effectAllowed = "move";
    });
    row.addEventListener("dragend", () => {
      this.draggedTabId = null;
      row.removeClass("is-dragging");
      this.clearDropIndicators();
    });
    row.addEventListener("dragover", (evt) => {
      if (!this.draggedTabId || this.draggedTabId === item.id) return;
      evt.preventDefault();
      const rect = row.getBoundingClientRect();
      const after = evt.clientY > rect.top + rect.height / 2;
      row.toggleClass("is-drop-before", !after);
      row.toggleClass("is-drop-after", after);
    });
    row.addEventListener("dragleave", () => {
      row.removeClass("is-drop-before", "is-drop-after");
    });
    row.addEventListener("drop", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      const rect = row.getBoundingClientRect();
      const after = evt.clientY > rect.top + rect.height / 2;
      row.removeClass("is-drop-before", "is-drop-after");
      if (this.draggedTabId && this.draggedTabId !== item.id) {
        actions.onReorderTabItem(
          this.draggedTabId,
          item.id,
          after,
          item.folderId ?? null
        );
      }
      this.draggedTabId = null;
    });
  }

  private showGroupMoreMenu(evt: MouseEvent, group: TabGroup, totalGroups: number): void {
    const actions = this.tabGroupActions;
    if (!actions) return;

    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Rename tab group")
        .setIcon("pencil")
        .onClick(() => {
          new TextPromptModal(this.app, {
            title: "Rename tab group",
            placeholder: "Tab group name",
            initialValue: group.name,
            submitLabel: "Rename",
            onSubmit: (name) => actions.onRenameGroup(group.id, name),
          }).open();
        })
    );

    menu.addItem((item) =>
      item
        .setTitle("New tab folder")
        .setIcon("folder-plus")
        .onClick(() => {
          new TextPromptModal(this.app, {
            title: "New tab folder",
            placeholder: "Folder name",
            submitLabel: "Create",
            onSubmit: (name) => actions.onCreateFolder(group.id, name),
          }).open();
        })
    );

    menu.addItem((item) =>
      item
        .setTitle("Clear unpinned tabs")
        .setIcon("x-square")
        .onClick(() => {
          actions.onClearUnpinnedTabs(group.id);
        })
    );

    menu.addItem((item) =>
      item
        .setTitle("Delete")
        .setIcon("trash-2")
        .setDisabled(totalGroups <= 1)
        .onClick(() => {
          actions.onDeleteGroup(group.id);
        })
    );

    menu.showAtMouseEvent(evt);
  }

  private showFolderMenu(evt: MouseEvent, group: TabGroup, folder: TabFolder): void {
    const actions = this.tabGroupActions;
    if (!actions) return;

    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Rename folder")
        .setIcon("pencil")
        .onClick(() => {
          new TextPromptModal(this.app, {
            title: "Rename tab folder",
            placeholder: "Folder name",
            initialValue: folder.name,
            submitLabel: "Rename",
            onSubmit: (name) => actions.onRenameFolder(group.id, folder.id, name),
          }).open();
        })
    );
    menu.addItem((item) =>
      item
        .setTitle("Delete folder")
        .setIcon("trash-2")
        .onClick(() => {
          actions.onDeleteFolder(group.id, folder.id);
        })
    );
    menu.showAtMouseEvent(evt);
  }

  private showTabItemMenu(evt: MouseEvent, group: TabGroup, tabItem: TabGroupItem): void {
    const actions = this.tabGroupActions;
    if (!actions) return;
    const settings = actions.getSettings();

    const menu = new Menu();

    menu.addItem((item) =>
      item
        .setTitle(tabItem.pinned ? "Unpin tab" : "Pin tab")
        .setIcon("pin")
        .onClick(() => actions.onTogglePinTabItem(tabItem.id))
    );

    if (tabItem.kind === "note") {
      const file = this.app.vault.getAbstractFileByPath(tabItem.target);
      if (file instanceof TFile) {
        menu.addItem((item) =>
          item
            .setTitle("Open in Right Sidebar")
            .setIcon("panel-right")
            .onClick(() => actions.onOpenFileInRightSidebar(file))
        );
      }
    }

    if (tabItem.folderId) {
      menu.addItem((item) =>
        item
          .setTitle("Remove from folder")
          .setIcon("folder-output")
          .onClick(() => actions.onMoveTabItemToFolder(tabItem.id, null))
      );
    }

    if (group.folders.length > 0) {
      for (const folder of group.folders) {
        if (folder.id === tabItem.folderId) continue;
        menu.addItem((item) =>
          item
            .setTitle(`Move to folder: ${folder.name}`)
            .setIcon("folder")
            .onClick(() => actions.onMoveTabItemToFolder(tabItem.id, folder.id))
        );
      }
    }

    const otherGroups = settings.tabGroups.filter((g) => g.id !== group.id);
    if (otherGroups.length > 0) {
      menu.addSeparator();
      for (const other of otherGroups) {
        menu.addItem((item) =>
          item
            .setTitle(`Move to group: ${other.name}`)
            .setIcon("copy")
            .onClick(() => actions.onMoveTabItemToGroup(tabItem.id, other.id))
        );
      }
    }

    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("Close tab")
        .setIcon("x")
        .onClick(() => actions.onCloseTabItem(tabItem.id))
    );

    menu.showAtMouseEvent(evt);
  }

  private toggleGroupPopover(anchorEl: HTMLElement): void {
    if (this.groupPopoverEl) {
      this.closeGroupPopover();
      return;
    }
    this.openGroupPopover(anchorEl);
  }

  private openGroupPopover(anchorEl: HTMLElement): void {
    const actions = this.tabGroupActions;
    if (!actions) return;

    this.closeGroupPopover();
    const settings = actions.getSettings();
    const activeGroup = getActiveTabGroup(settings);

    const popover = document.body.createDiv({ cls: "hm-tabg-popover" });
    this.groupPopoverEl = popover;

    popover.createDiv({ cls: "hm-tabg-popover-title", text: "Tab groups" });

    const list = popover.createDiv({ cls: "hm-tabg-popover-list" });
    for (const group of settings.tabGroups) {
      const row = list.createDiv({
        cls: `hm-tabg-popover-item${group.id === activeGroup.id ? " is-active" : ""}`,
        attr: { draggable: "true" },
      });

      const dragHandle = row.createSpan({ cls: "hm-tabg-popover-grip" });
      setIcon(dragHandle, "grip-vertical");

      const groupIcon = row.createSpan({ cls: "hm-tabg-popover-icon" });
      setIcon(groupIcon, "copy");

      row.createSpan({ cls: "hm-tabg-popover-name", text: group.name });

      const itemMoreBtn = row.createEl("button", {
        cls: "hm-tabg-popover-more",
        attr: {
          type: "button",
          "aria-label": "Tab group options",
          title: "Tab group options",
        },
      });
      setIcon(itemMoreBtn, "more-horizontal");
      itemMoreBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        const menu = new Menu();
        menu.addItem((item) =>
          item
            .setTitle("Rename tab group")
            .setIcon("pencil")
            .onClick(() => {
              this.closeGroupPopover();
              new TextPromptModal(this.app, {
                title: "Rename tab group",
                placeholder: "Enter name for this group...",
                initialValue: group.name,
                submitLabel: "Rename",
                onSubmit: (name) => actions.onRenameGroup(group.id, name),
              }).open();
            })
        );
        menu.addItem((item) =>
          item
            .setTitle("Delete")
            .setIcon("trash-2")
            .setDisabled(settings.tabGroups.length <= 1)
            .onClick(() => {
              this.closeGroupPopover();
              actions.onDeleteGroup(group.id);
            })
        );
        menu.showAtMouseEvent(evt);
      });

      row.addEventListener("click", () => {
        this.closeGroupPopover();
        actions.onSwitchGroup(group.id);
      });

      row.addEventListener("dragstart", (evt) => {
        this.draggedGroupId = group.id;
        row.addClass("is-dragging");
        evt.dataTransfer?.setData("text/plain", group.id);
        if (evt.dataTransfer) evt.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragend", () => {
        this.draggedGroupId = null;
        row.removeClass("is-dragging");
      });
      row.addEventListener("dragover", (evt) => {
        if (!this.draggedGroupId || this.draggedGroupId === group.id) return;
        evt.preventDefault();
        const rect = row.getBoundingClientRect();
        const after = evt.clientY > rect.top + rect.height / 2;
        row.toggleClass("is-drop-before", !after);
        row.toggleClass("is-drop-after", after);
      });
      row.addEventListener("dragleave", () => {
        row.removeClass("is-drop-before", "is-drop-after");
      });
      row.addEventListener("drop", (evt) => {
        evt.preventDefault();
        const rect = row.getBoundingClientRect();
        const after = evt.clientY > rect.top + rect.height / 2;
        row.removeClass("is-drop-before", "is-drop-after");
        if (this.draggedGroupId && this.draggedGroupId !== group.id) {
          actions.onReorderGroups(this.draggedGroupId, group.id, after);
          this.openGroupPopover(anchorEl);
        }
        this.draggedGroupId = null;
      });
    }

    popover.createDiv({ cls: "hm-tabg-popover-divider" });

    const newBtn = popover.createEl("button", {
      cls: "hm-tabg-popover-new",
      attr: { type: "button" },
    });
    const plusIcon = newBtn.createSpan({ cls: "hm-tabg-popover-plus" });
    setIcon(plusIcon, "plus");
    newBtn.createSpan({ text: "New tab group" });
    newBtn.addEventListener("click", () => {
      this.closeGroupPopover();
      new TextPromptModal(this.app, {
        title: "New tab group",
        placeholder: "Enter name for this group...",
        submitLabel: "Create",
        onSubmit: (name) => actions.onCreateGroup(name),
      }).open();
    });

    // Position next to trigger
    const rect = anchorEl.getBoundingClientRect();
    const popWidth = 220;
    const left = Math.min(rect.left, window.innerWidth - popWidth - 12);
    const top = Math.min(rect.bottom + 6, window.innerHeight - 260);
    popover.style.left = `${Math.max(8, left)}px`;
    popover.style.top = `${Math.max(8, top)}px`;
  }

  private closeGroupPopover(): void {
    if (this.groupPopoverEl) {
      this.groupPopoverEl.remove();
      this.groupPopoverEl = null;
    }
  }

  private isItemActive(item: TabGroupItem): boolean {
    if (!this.activeTabItemTarget) return false;
    if (this.activeTabItemTarget.kind === "tag") {
      return item.kind === "tag" && item.target === this.activeTabItemTarget.target;
    }
    return item.kind !== "tag" && item.target === this.activeTabItemTarget.target;
  }

  private updateActiveTabItemStyles(): void {
    if (!this.tabGroupSectionEl) return;
    const rows = this.tabGroupSectionEl.querySelectorAll<HTMLElement>(".hm-tabg-item");
    for (const row of Array.from(rows)) {
      const kind = row.dataset.tabKind;
      const target = row.dataset.tabTarget;
      let active = false;
      if (this.activeTabItemTarget && target) {
        if (this.activeTabItemTarget.kind === "tag") {
          active = kind === "tag" && target === this.activeTabItemTarget.target;
        } else {
          active = kind !== "tag" && target === this.activeTabItemTarget.target;
        }
      }
      row.toggleClass("is-active", active);
    }
  }

  private getIconForTabItem(item: TabGroupItem): string {
    switch (item.kind) {
      case "tag":
        return "hash";
      case "canvas":
        return "map";
      case "note":
        return "file-text";
      default:
        return "file";
    }
  }

  private clearDropIndicators(): void {
    if (!this.tabGroupSectionEl) return;
    const els = this.tabGroupSectionEl.querySelectorAll(
      ".is-drop-before, .is-drop-after, .is-drop-target, .is-drop-root"
    );
    for (const el of Array.from(els)) {
      el.removeClass("is-drop-before", "is-drop-after", "is-drop-target", "is-drop-root");
    }
  }
}
