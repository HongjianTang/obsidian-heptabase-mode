import { App, PluginSettingTab, Setting, SettingDefinitionItem } from "obsidian";
import type HeptabaseModePlugin from "./main";
import { HeptabaseModeSettings, SidebarTab, TodoFilter, TodoGroupBy } from "./types";

export class HeptabaseModeSettingTab extends PluginSettingTab {
  plugin: HeptabaseModePlugin;

  constructor(app: App, plugin: HeptabaseModePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  getSettingDefinitions(): SettingDefinitionItem<keyof HeptabaseModeSettings>[] {
    return [
      {
        name: "Enable tab groups",
        desc: "Hide main editor tab headers and manage open notes, canvases, and tags as tab groups in the left sidebar.",
        control: { type: "toggle", key: "enableTabGroups" },
      },
      {
        name: "Default workspace tab",
        desc: "The tab shown when opening a new Heptabase Mode main view.",
        control: {
          type: "dropdown",
          key: "defaultTab",
          options: {
            journal: "Journal",
            todo: "Todo",
            library: "Card library",
            canvas: "Canvas",
            tags: "Tags",
          },
        },
      },
      {
        name: "Auto-open left sidebar",
        desc: "Automatically attach the Heptabase Mode navigation sidebar on startup.",
        control: { type: "toggle", key: "autoOpenLeftSidebar" },
      },
      {
        name: "Auto-open right sidebar",
        desc: "Automatically attach the Heptabase Mode notes right sidebar on startup.",
        control: { type: "toggle", key: "autoOpenRightSidebar" },
      },
      {
        name: "Right sidebar default note mode",
        desc: "Initial mode when adding a new note to the right sidebar.",
        control: {
          type: "dropdown",
          key: "rightSidebarDefaultMode",
          options: {
            preview: "Preview",
            edit: "Edit",
          },
        },
      },
      {
        type: "group",
        heading: "Journal",
        items: [
          {
            name: "Journal folder",
            desc: "Folder path prefix used to discover and watch daily journal notes.",
            control: {
              type: "text",
              key: "journalFolder",
              placeholder: "Journals/Day",
            },
          },
          {
            name: "Journal template path",
            desc: "Optional template note for new daily journals. Leave empty to use Obsidian's daily notes template setting.",
            control: {
              type: "text",
              key: "journalTemplate",
              placeholder: "Templates/Daily Note.md",
            },
          },
          {
            name: "Journal default mode",
            desc: "Initial mode when opening the journal view.",
            control: {
              type: "dropdown",
              key: "journalDefaultMode",
              options: {
                edit: "Edit",
                preview: "Preview",
              },
            },
          },
          {
            name: "Week starts on",
            desc: "First day of the week in the journal week strip and calendar.",
            control: {
              type: "dropdown",
              key: "weekStartDay",
              options: {
                "1": "Monday",
                "0": "Sunday",
              },
            },
          },
        ],
      },
      {
        type: "group",
        heading: "Card library",
        items: [
          {
            name: "Journal folder prefix",
            desc: "Folder prefix used to classify journal cards and apply journal filters in card library.",
            control: {
              type: "text",
              key: "libraryJournalFolderPrefix",
              placeholder: "Journals/",
            },
          },
          {
            name: "Cards per page",
            desc: "Number of cards rendered per batch in card library (10–200).",
            control: {
              type: "slider",
              key: "libraryPageSize",
              min: 10,
              max: 200,
              step: 10,
            },
          },
        ],
      },
      {
        type: "group",
        heading: "Todo",
        items: [
          {
            name: "Default task filter",
            desc: "Initial status filter when opening the todo view.",
            control: {
              type: "dropdown",
              key: "todoDefaultFilter",
              options: {
                open: "Open",
                done: "Done",
                all: "All",
              },
            },
          },
          {
            name: "Default task grouping",
            desc: "Initial grouping mode when opening the todo view.",
            control: {
              type: "dropdown",
              key: "todoDefaultGroupBy",
              options: {
                note: "Note",
                folder: "Folder",
                status: "Status",
                none: "None",
              },
            },
          },
        ],
      },
    ];
  }

  getControlValue(key: string): unknown {
    if (key === "weekStartDay") {
      return String(this.plugin.settings.weekStartDay);
    }
    return this.plugin.settings[key as keyof HeptabaseModeSettings];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    switch (key) {
      case "enableTabGroups":
        this.plugin.settings.enableTabGroups = Boolean(value);
        await this.plugin.saveSettings();
        this.plugin.applyTabGroupsEnabledState();
        return;
      case "defaultTab":
        this.plugin.settings.defaultTab = value as SidebarTab;
        break;
      case "autoOpenLeftSidebar":
        this.plugin.settings.autoOpenLeftSidebar = Boolean(value);
        break;
      case "autoOpenRightSidebar":
        this.plugin.settings.autoOpenRightSidebar = Boolean(value);
        break;
      case "rightSidebarDefaultMode":
        this.plugin.settings.rightSidebarDefaultMode = value as "preview" | "edit";
        break;
      case "journalFolder":
        this.plugin.settings.journalFolder = typeof value === "string" ? value.trim() : "";
        break;
      case "journalTemplate":
        this.plugin.settings.journalTemplate = typeof value === "string" ? value.trim() : "";
        break;
      case "journalDefaultMode":
        this.plugin.settings.journalDefaultMode = value as "edit" | "preview";
        break;
      case "weekStartDay":
        this.plugin.settings.weekStartDay = value === "0" || value === 0 ? 0 : 1;
        break;
      case "libraryJournalFolderPrefix":
        this.plugin.settings.libraryJournalFolderPrefix =
          typeof value === "string" ? value.trim() : "";
        break;
      case "libraryPageSize":
        if (typeof value === "number") {
          this.plugin.settings.libraryPageSize = value;
        }
        break;
      case "todoDefaultFilter":
        this.plugin.settings.todoDefaultFilter = value as TodoFilter;
        break;
      case "todoDefaultGroupBy":
        this.plugin.settings.todoDefaultGroupBy = value as TodoGroupBy;
        break;
      default:
        return;
    }
    await this.plugin.saveSettings();
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Enable tab groups")
      .setDesc(
        "Hide main editor tab headers and manage open notes, canvases, and tags as tab groups in the left sidebar."
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableTabGroups)
          .onChange(async (value) => {
            this.plugin.settings.enableTabGroups = value;
            await this.plugin.saveSettings();
            this.plugin.applyTabGroupsEnabledState();
          })
      );

    new Setting(containerEl)
      .setName("Default workspace tab")
      .setDesc("The tab shown when opening a new Heptabase Mode main view.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("journal", "Journal")
          .addOption("todo", "Todo")
          .addOption("library", "Card library")
          .addOption("canvas", "Canvas")
          .addOption("tags", "Tags")
          .setValue(this.plugin.settings.defaultTab)
          .onChange(async (value) => {
            this.plugin.settings.defaultTab = value as SidebarTab;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Auto-open left sidebar")
      .setDesc("Automatically attach the Heptabase Mode navigation sidebar on startup.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoOpenLeftSidebar)
          .onChange(async (value) => {
            this.plugin.settings.autoOpenLeftSidebar = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Auto-open right sidebar")
      .setDesc("Automatically attach the Heptabase Mode notes right sidebar on startup.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoOpenRightSidebar)
          .onChange(async (value) => {
            this.plugin.settings.autoOpenRightSidebar = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Right sidebar default note mode")
      .setDesc("Initial mode when adding a new note to the right sidebar.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("preview", "Preview")
          .addOption("edit", "Edit")
          .setValue(this.plugin.settings.rightSidebarDefaultMode)
          .onChange(async (value) => {
            this.plugin.settings.rightSidebarDefaultMode = value as "preview" | "edit";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Journal").setHeading();

    new Setting(containerEl)
      .setName("Journal folder")
      .setDesc("Folder path prefix used to discover and watch daily journal notes.")
      .addText((text) =>
        text
          .setPlaceholder("Journals/Day")
          .setValue(this.plugin.settings.journalFolder)
          .onChange(async (value) => {
            this.plugin.settings.journalFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Journal template path")
      .setDesc(
        "Optional template note for new daily journals. Leave empty to use Obsidian's daily notes template setting."
      )
      .addText((text) =>
        text
          .setPlaceholder("Templates/Daily Note.md")
          .setValue(this.plugin.settings.journalTemplate)
          .onChange(async (value) => {
            this.plugin.settings.journalTemplate = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Journal default mode")
      .setDesc("Initial mode when opening the journal view.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("edit", "Edit")
          .addOption("preview", "Preview")
          .setValue(this.plugin.settings.journalDefaultMode)
          .onChange(async (value) => {
            this.plugin.settings.journalDefaultMode = value as "edit" | "preview";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Week starts on")
      .setDesc("First day of the week in the journal week strip and calendar.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("1", "Monday")
          .addOption("0", "Sunday")
          .setValue(String(this.plugin.settings.weekStartDay))
          .onChange(async (value) => {
            this.plugin.settings.weekStartDay = value === "0" ? 0 : 1;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Card library").setHeading();

    new Setting(containerEl)
      .setName("Journal folder prefix")
      .setDesc(
        "Folder prefix used to classify journal cards and apply journal filters in card library."
      )
      .addText((text) =>
        text
          .setPlaceholder("Journals/")
          .setValue(this.plugin.settings.libraryJournalFolderPrefix)
          .onChange(async (value) => {
            this.plugin.settings.libraryJournalFolderPrefix = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Cards per page")
      .setDesc("Number of cards rendered per batch in card library (10–200).")
      .addSlider((slider) =>
        slider
          .setLimits(10, 200, 10)
          .setValue(this.plugin.settings.libraryPageSize)
          .onChange(async (value) => {
            this.plugin.settings.libraryPageSize = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Todo").setHeading();

    new Setting(containerEl)
      .setName("Default task filter")
      .setDesc("Initial status filter when opening the todo view.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("open", "Open")
          .addOption("done", "Done")
          .addOption("all", "All")
          .setValue(this.plugin.settings.todoDefaultFilter)
          .onChange(async (value) => {
            this.plugin.settings.todoDefaultFilter = value as TodoFilter;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Default task grouping")
      .setDesc("Initial grouping mode when opening the todo view.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("note", "Note")
          .addOption("folder", "Folder")
          .addOption("status", "Status")
          .addOption("none", "None")
          .setValue(this.plugin.settings.todoDefaultGroupBy)
          .onChange(async (value) => {
            this.plugin.settings.todoDefaultGroupBy = value as TodoGroupBy;
            await this.plugin.saveSettings();
          })
      );
  }
}
