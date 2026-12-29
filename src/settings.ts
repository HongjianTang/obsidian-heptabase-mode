import { App, PluginSettingTab, Setting } from "obsidian";
import type HeptabaseModePlugin from "./main";
import { SidebarTab, TodoFilter, TodoGroupBy } from "./types";

export class HeptabaseModeSettingTab extends PluginSettingTab {
  plugin: HeptabaseModePlugin;

  constructor(app: App, plugin: HeptabaseModePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("General").setHeading();

    new Setting(containerEl)
      .setName("Enable Tab Groups")
      .setDesc(
        "Hide main editor tab headers and manage open notes, canvases, and tags as Heptabase-style tab groups in the left sidebar."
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
          .addOption("library", "Card Library")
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
      .setDesc("Automatically attach the Heptabase Mode Notes right sidebar on startup.")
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
      .setDesc(
        "Folder path prefix used to discover and watch daily journal notes (e.g. Journals/Day)."
      )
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
        "Optional template note for new daily journals. Leave empty to use Obsidian's Daily Notes template setting."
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
      .setDesc("Initial mode when opening the Journal view.")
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
      .setDesc("First day of the week in the Journal week strip and calendar.")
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

    new Setting(containerEl).setName("Card Library").setHeading();

    new Setting(containerEl)
      .setName("Journal folder prefix")
      .setDesc(
        "Folder prefix used to classify journal cards and apply journal filters in Card Library."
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
      .setDesc("Number of cards rendered per batch in Card Library (10–200).")
      .addSlider((slider) =>
        slider
          .setLimits(10, 200, 10)
          .setValue(this.plugin.settings.libraryPageSize)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.libraryPageSize = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Todo").setHeading();

    new Setting(containerEl)
      .setName("Default task filter")
      .setDesc("Initial status filter when opening the Todo view.")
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
      .setDesc("Initial grouping mode when opening the Todo view.")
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
