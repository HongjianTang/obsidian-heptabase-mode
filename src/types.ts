export const VIEW_TYPE_HEPTABASE_MODE = "heptabase-mode-sidebar";
export const VIEW_TYPE_HEPTABASE_MODE_MAIN = "heptabase-mode-main";
export const VIEW_TYPE_HEPTABASE_MODE_JOURNAL = "heptabase-mode-journal";
export const VIEW_TYPE_HEPTABASE_MODE_TODO = "heptabase-mode-todo";
export const VIEW_TYPE_HEPTABASE_MODE_LIBRARY = "heptabase-mode-library";
export const VIEW_TYPE_HEPTABASE_MODE_CANVAS = "heptabase-mode-canvas";
export const VIEW_TYPE_HEPTABASE_MODE_RIGHT = "heptabase-mode-right";
export const VIEW_TYPE_HEPTABASE_MODE_TAGS = "heptabase-mode-tags";

export type SidebarTab = "journal" | "todo" | "library" | "canvas" | "tags";

export type TodoFilter = "open" | "done" | "all";

export type TodoGroupBy = "note" | "folder" | "status" | "none";

export type LibraryFilter = "all" | "notes" | "journals";

export type LibraryLayout = "grid" | "list";

export type TabItemKind = "note" | "canvas" | "tag" | "file";

export interface TabGroupItem {
  id: string;
  kind: TabItemKind;
  target: string;
  title: string;
  pinned?: boolean;
  folderId?: string | null;
}

export interface TabFolder {
  id: string;
  name: string;
  collapsed?: boolean;
}

export interface TabGroup {
  id: string;
  name: string;
  folders: TabFolder[];
  items: TabGroupItem[];
}

export interface HeptabaseModeSettings {
  enableTabGroups: boolean;
  tabGroups: TabGroup[];
  activeTabGroupId: string;
  defaultTab: SidebarTab;
  autoOpenLeftSidebar: boolean;
  autoOpenRightSidebar: boolean;
  rightSidebarDefaultMode: "preview" | "edit";
  journalFolder: string;
  journalTemplate: string;
  journalDefaultMode: "edit" | "preview";
  weekStartDay: 1 | 0;
  libraryJournalFolderPrefix: string;
  libraryPageSize: number;
  todoDefaultFilter: TodoFilter;
  todoDefaultGroupBy: TodoGroupBy;
}

export const DEFAULT_TAB_GROUP_ID = "default";

export const DEFAULT_SETTINGS: HeptabaseModeSettings = {
  enableTabGroups: false,
  tabGroups: [
    {
      id: DEFAULT_TAB_GROUP_ID,
      name: "Default",
      folders: [],
      items: [],
    },
  ],
  activeTabGroupId: DEFAULT_TAB_GROUP_ID,
  defaultTab: "journal",
  autoOpenLeftSidebar: true,
  autoOpenRightSidebar: true,
  rightSidebarDefaultMode: "preview",
  journalFolder: "Journals/Day",
  journalTemplate: "",
  journalDefaultMode: "edit",
  weekStartDay: 1,
  libraryJournalFolderPrefix: "Journals/",
  libraryPageSize: 40,
  todoDefaultFilter: "open",
  todoDefaultGroupBy: "note",
};

export interface TaskItem {
  path: string;
  basename: string;
  line: number;
  rawLine: string;
  text: string;
  completed: boolean;
}
