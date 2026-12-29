import { ItemView, ViewStateResult, WorkspaceLeaf } from "obsidian";
import {
  DEFAULT_SETTINGS,
  HeptabaseModeSettings,
  SidebarTab,
  VIEW_TYPE_HEPTABASE_MODE_MAIN,
} from "../types";
import { HeptabaseModeJournalView } from "./journal-view";
import { HeptabaseModeTodoView } from "./todo-view";
import { HeptabaseModeLibraryView } from "./library-view";
import { HeptabaseModeCanvasView } from "./canvas-view";
import { HeptabaseModeTagsView, TagsViewState } from "./tags-view";

interface WorkspacePanel {
  open(): Promise<void>;
  close(): Promise<void>;
  onHide?(): void | Promise<void>;
  onShow?(): void | Promise<void>;
}

interface MainWorkspaceViewState {
  activeTab?: SidebarTab;
  tagsState?: TagsViewState;
}

const TAB_META: Record<SidebarTab, { title: string; icon: string }> = {
  journal: { title: "Journal", icon: "calendar-days" },
  todo: { title: "Todo", icon: "check-square" },
  library: { title: "Card Library", icon: "library" },
  canvas: { title: "Canvas", icon: "map" },
  tags: { title: "Tags", icon: "hash" },
};

function isSidebarTab(value: unknown): value is SidebarTab {
  return (
    value === "journal" ||
    value === "todo" ||
    value === "library" ||
    value === "canvas" ||
    value === "tags"
  );
}

export class HeptabaseModeMainView extends ItemView {
  private activeTab: SidebarTab = "journal";
  private rootEl: HTMLElement | null = null;
  private panels = new Map<SidebarTab, WorkspacePanel>();
  private panelEls = new Map<SidebarTab, HTMLElement>();
  private pendingTagsState: TagsViewState | null = null;
  private isOpen = false;
  private onOpenTaskCountChange?: (count: number) => void;
  private onActiveTabChange?: (tab: SidebarTab) => void;
  private onAddTagToTabGroup?: (fullTag: string) => void;
  private getSettings: () => HeptabaseModeSettings;

  constructor(
    leaf: WorkspaceLeaf,
    options?: {
      onOpenTaskCountChange?: (count: number) => void;
      onActiveTabChange?: (tab: SidebarTab) => void;
      onAddTagToTabGroup?: (fullTag: string) => void;
      getSettings?: () => HeptabaseModeSettings;
    }
  ) {
    super(leaf);
    this.onOpenTaskCountChange = options?.onOpenTaskCountChange;
    this.onActiveTabChange = options?.onActiveTabChange;
    this.onAddTagToTabGroup = options?.onAddTagToTabGroup;
    this.getSettings = options?.getSettings ?? (() => DEFAULT_SETTINGS);
    this.activeTab = this.getSettings().defaultTab;
  }

  getViewType(): string {
    return VIEW_TYPE_HEPTABASE_MODE_MAIN;
  }

  getDisplayText(): string {
    return TAB_META[this.activeTab].title;
  }

  getIcon(): string {
    return TAB_META[this.activeTab].icon;
  }

  getActiveTab(): SidebarTab {
    return this.activeTab;
  }

  getState(): Record<string, unknown> {
    const tagsPanel = this.panels.get("tags");
    const tagsState =
      tagsPanel instanceof HeptabaseModeTagsView
        ? tagsPanel.getState()
        : this.pendingTagsState ?? undefined;

    return {
      activeTab: this.activeTab,
      ...(tagsState ? { tagsState } : {}),
    };
  }

  async setState(
    state: MainWorkspaceViewState,
    result: ViewStateResult
  ): Promise<void> {
    await super.setState(state, result);

    if (state?.tagsState && typeof state.tagsState === "object") {
      this.pendingTagsState = state.tagsState;
      const tagsPanel = this.panels.get("tags");
      if (tagsPanel instanceof HeptabaseModeTagsView) {
        tagsPanel.applyState(state.tagsState);
      }
    }

    const nextTab = isSidebarTab(state?.activeTab)
      ? state.activeTab
      : this.activeTab;

    if (this.isOpen) {
      await this.selectTab(nextTab, false);
    } else {
      this.activeTab = nextTab;
    }
  }

  async onOpen(): Promise<void> {
    this.isOpen = true;
    const root = this.containerEl.children[1] as HTMLElement;
    root.empty();
    root.addClass("hm-workspace-root");
    this.rootEl = root;

    await this.selectTab(this.activeTab, false);
  }

  async onClose(): Promise<void> {
    this.isOpen = false;
    for (const panel of this.panels.values()) {
      await panel.close();
    }
    this.panels.clear();
    this.panelEls.clear();
    this.rootEl = null;
  }

  async selectTab(tab: SidebarTab, persist = true): Promise<void> {
    const prevTab = this.activeTab;
    const prevPanel = this.panels.get(prevTab);

    if (prevTab !== tab && prevPanel?.onHide) {
      await prevPanel.onHide();
    }

    this.activeTab = tab;

    if (this.rootEl) {
      const panel = await this.ensurePanel(tab);
      for (const [key, el] of this.panelEls.entries()) {
        el.toggleClass("is-hidden", key !== tab);
      }
      if (panel.onShow) {
        await panel.onShow();
      }
    }

    this.updateLeafHeader();
    this.onActiveTabChange?.(tab);

    if (persist) {
      this.app.workspace.requestSaveLayout();
    }
  }

  async selectJournalDate(date: Date): Promise<void> {
    await this.selectTab("journal");
    const panel = this.panels.get("journal");
    if (panel instanceof HeptabaseModeJournalView) {
      await panel.selectDate(date);
    }
  }

  async selectTag(fullTag: string): Promise<void> {
    await this.selectTab("tags");
    const panel = this.panels.get("tags");
    if (panel instanceof HeptabaseModeTagsView) {
      panel.selectTag(fullTag);
    }
  }

  private async ensurePanel(tab: SidebarTab): Promise<WorkspacePanel> {
    const existing = this.panels.get(tab);
    if (existing) return existing;

    if (!this.rootEl) {
      throw new Error("Main workspace view is not mounted.");
    }

    const panelEl = this.rootEl.createDiv({ cls: "hm-workspace-panel" });
    this.panelEls.set(tab, panelEl);

    let panel: WorkspacePanel;
    if (tab === "journal") {
      panel = new HeptabaseModeJournalView(this.app, panelEl, this.getSettings);
    } else if (tab === "todo") {
      panel = new HeptabaseModeTodoView(
        this.app,
        panelEl,
        this.onOpenTaskCountChange,
        this.getSettings
      );
    } else if (tab === "library") {
      panel = new HeptabaseModeLibraryView(this.app, panelEl, this.getSettings);
    } else if (tab === "canvas") {
      panel = new HeptabaseModeCanvasView(this.app, panelEl);
    } else {
      const tagsPanel = new HeptabaseModeTagsView(
        this.app,
        panelEl,
        this.onAddTagToTabGroup
      );
      if (this.pendingTagsState) {
        tagsPanel.applyState(this.pendingTagsState);
      }
      panel = tagsPanel;
    }

    this.panels.set(tab, panel);
    if (panel instanceof HeptabaseModeJournalView ||
        panel instanceof HeptabaseModeTodoView ||
        panel instanceof HeptabaseModeLibraryView ||
        panel instanceof HeptabaseModeCanvasView ||
        panel instanceof HeptabaseModeTagsView) {
      this.addChild(panel);
    }
    await panel.open();
    return panel;
  }

  private updateLeafHeader(): void {
    const title = TAB_META[this.activeTab].title;
    const headerTitleEl = this.containerEl.querySelector(
      ".view-header-title"
    ) as HTMLElement | null;
    if (headerTitleEl) {
      headerTitleEl.setText(title);
    }
    const leaf = this.leaf as WorkspaceLeaf & {
      updateHeader?: () => void;
      tabHeaderInnerTitleEl?: HTMLElement;
    };
    if (leaf.tabHeaderInnerTitleEl) {
      leaf.tabHeaderInnerTitleEl.setText(title);
    }
    leaf.updateHeader?.();
  }
}
