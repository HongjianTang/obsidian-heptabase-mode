import {
  App,
  Component,
  MarkdownRenderer,
  TFile,
  setIcon,
} from "obsidian";
import {
  ensureJournalFile,
  findJournalFile,
  formatDate,
  getDailyNotesConfig,
  getJournalFiles,
  getWeekDays,
  getWeekStart,
  getWeekdayShort,
  isInJournalFolder,
  readDailyTemplate,
} from "../journal-utils";
import { DEFAULT_SETTINGS, HeptabaseModeSettings } from "../types";

export class HeptabaseModeJournalView extends Component {
  private app: App;
  private containerEl: HTMLElement;
  private getSettings: () => HeptabaseModeSettings;
  private selectedDate = new Date();
  private weekStart: Date;
  private calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  private calendarOpen = false;
  private mode: "edit" | "preview";

  private headerEl!: HTMLElement;
  private bodyEl!: HTMLElement;
  private calendarPopoverEl: HTMLElement | null = null;
  private editorEl: HTMLTextAreaElement | null = null;
  private statusEl: HTMLElement | null = null;
  private previewComponent: Component | null = null;

  private currentFile: TFile | null = null;
  private pendingContent: string | null = null;
  private saveTimer: number | null = null;
  private isSaving = false;

  constructor(
    app: App,
    containerEl: HTMLElement,
    getSettings: () => HeptabaseModeSettings = () => DEFAULT_SETTINGS
  ) {
    super();
    this.app = app;
    this.containerEl = containerEl;
    this.getSettings = getSettings;
    const settings = this.getSettings();
    this.weekStart = getWeekStart(new Date(), settings.weekStartDay);
    this.mode = settings.journalDefaultMode;
  }

  async open(): Promise<void> {
    const root = this.containerEl;
    root.empty();
    root.addClass("hm-journal-view-root");

    this.headerEl = root.createDiv({ cls: "hm-jv-header" });
    this.bodyEl = root.createDiv({ cls: "hm-jv-body" });

    this.registerDomEvent(activeDocument, "mousedown", (evt: MouseEvent) => {
      if (!this.calendarOpen || !this.calendarPopoverEl) return;
      const target = evt.target as Node | null;
      if (
        target &&
        !this.calendarPopoverEl.contains(target) &&
        !this.headerEl.querySelector(".hm-jv-split-btn")?.contains(target)
      ) {
        this.closeCalendarPopover();
      }
    });
    this.registerDomEvent(activeDocument, "keydown", (evt: KeyboardEvent) => {
      if (evt.key === "Escape" && this.calendarOpen) {
        this.closeCalendarPopover();
      }
    });

    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (
          file instanceof TFile &&
          isInJournalFolder(file.path, this.getSettings().journalFolder)
        ) {
          this.renderWeekStrip();
          if (file.basename === formatDate(this.selectedDate) && !this.isSaving) {
            void this.renderBody();
          }
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (
          file instanceof TFile &&
          isInJournalFolder(file.path, this.getSettings().journalFolder)
        ) {
          this.renderWeekStrip();
          if (file.basename === formatDate(this.selectedDate)) {
            void this.renderBody();
          }
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (
          file instanceof TFile &&
          this.currentFile &&
          file.path === this.currentFile.path &&
          !this.isSaving &&
          activeDocument.activeElement !== this.editorEl
        ) {
          void this.renderBody();
        }
      })
    );

    await this.renderAll();
  }

  async close(): Promise<void> {
    this.closeCalendarPopover();
    await this.flushSave();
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

  async onHide(): Promise<void> {
    this.closeCalendarPopover();
    await this.flushSave();
  }

  async selectDate(date: Date): Promise<void> {
    await this.flushSave();
    this.selectedDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    this.weekStart = getWeekStart(this.selectedDate, this.getSettings().weekStartDay);
    this.calendarMonth = new Date(
      this.selectedDate.getFullYear(),
      this.selectedDate.getMonth(),
      1
    );
    this.closeCalendarPopover();
    await this.renderAll();
  }

  private closeCalendarPopover(): void {
    this.calendarOpen = false;
    this.calendarPopoverEl?.remove();
    this.calendarPopoverEl = null;
  }

  private toggleCalendarPopover(): void {
    if (this.calendarOpen) {
      this.closeCalendarPopover();
      return;
    }
    this.calendarMonth = new Date(
      this.selectedDate.getFullYear(),
      this.selectedDate.getMonth(),
      1
    );
    this.calendarOpen = true;
    this.renderCalendarPopover();
  }

  private async shiftWeek(deltaDays: number): Promise<void> {
    await this.flushSave();
    const nextStart = new Date(this.weekStart);
    nextStart.setDate(nextStart.getDate() + deltaDays);
    this.weekStart = nextStart;

    const nextSelected = new Date(this.selectedDate);
    nextSelected.setDate(nextSelected.getDate() + deltaDays);
    this.selectedDate = nextSelected;

    await this.renderAll();
  }

  private async renderAll(): Promise<void> {
    this.renderWeekStrip();
    await this.renderBody();
  }

  private renderWeekStrip(): void {
    if (!this.headerEl) return;
    this.headerEl.empty();

    const bar = this.headerEl.createDiv({ cls: "hm-jv-bar" });

    // Prev week chevron
    const prevBtn = bar.createEl("button", {
      cls: "hm-jv-nav-arrow",
      attr: { type: "button", "aria-label": "Previous week" },
    });
    setIcon(prevBtn, "chevron-left");
    prevBtn.addEventListener("click", () => void this.shiftWeek(-7));

    // Inline 7-day strip (Mon–Sun)
    const strip = bar.createDiv({ cls: "hm-jv-week-strip" });
    const days = getWeekDays(this.weekStart);
    const todayStr = formatDate(new Date());
    const selectedStr = formatDate(this.selectedDate);
    const journalDates = new Set(
      getJournalFiles(this.app, this.getSettings().journalFolder).map((f) => f.basename)
    );

    for (const day of days) {
      const dateStr = formatDate(day);
      const cell = strip.createEl("button", {
        cls: "hm-jv-day-btn",
        attr: { type: "button", title: dateStr },
      });
      if (dateStr === selectedStr) cell.addClass("is-selected");
      if (dateStr === todayStr) cell.addClass("is-today");
      if (journalDates.has(dateStr)) cell.addClass("has-entry");

      cell.createSpan({ cls: "hm-jv-day-name", text: getWeekdayShort(day) });
      cell.createSpan({ cls: "hm-jv-day-num", text: String(day.getDate()) });

      cell.addEventListener("click", () => void this.selectDate(day));
    }

    // Next week chevron
    const nextBtn = bar.createEl("button", {
      cls: "hm-jv-nav-arrow",
      attr: { type: "button", "aria-label": "Next week" },
    });
    setIcon(nextBtn, "chevron-right");
    nextBtn.addEventListener("click", () => void this.shiftWeek(7));

    // Today split button (Today | v)
    const split = bar.createDiv({ cls: "hm-jv-split-btn" });
    const todayBtn = split.createEl("button", {
      cls: "hm-jv-today-btn",
      text: "Today",
      attr: { type: "button" },
    });
    todayBtn.addEventListener("click", () => void this.selectDate(new Date()));

    const dropBtn = split.createEl("button", {
      cls: "hm-jv-drop-btn",
      attr: {
        type: "button",
        "aria-label": "Open calendar",
        title: "Open calendar",
        "aria-expanded": this.calendarOpen ? "true" : "false",
      },
    });
    setIcon(dropBtn, "chevron-down");
    dropBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.toggleCalendarPopover();
    });

    if (this.calendarOpen) {
      this.renderCalendarPopover();
    }
  }

  private renderCalendarPopover(): void {
    this.calendarPopoverEl?.remove();
    if (!this.calendarOpen) return;

    const popover = this.headerEl.createDiv({ cls: "hm-jv-cal-popover" });
    this.calendarPopoverEl = popover;

    // Header: Month Year + < >
    const calHeader = popover.createDiv({ cls: "hm-jv-cal-header" });
    const monthLabel = this.calendarMonth.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
    calHeader.createDiv({ cls: "hm-jv-cal-month", text: monthLabel });

    const calNav = calHeader.createDiv({ cls: "hm-jv-cal-nav" });
    const prevMonthBtn = calNav.createEl("button", {
      cls: "hm-jv-icon-btn",
      attr: { type: "button", "aria-label": "Previous month" },
    });
    setIcon(prevMonthBtn, "chevron-left");
    prevMonthBtn.addEventListener("click", () => {
      this.calendarMonth = new Date(
        this.calendarMonth.getFullYear(),
        this.calendarMonth.getMonth() - 1,
        1
      );
      this.renderCalendarPopover();
    });

    const nextMonthBtn = calNav.createEl("button", {
      cls: "hm-jv-icon-btn",
      attr: { type: "button", "aria-label": "Next month" },
    });
    setIcon(nextMonthBtn, "chevron-right");
    nextMonthBtn.addEventListener("click", () => {
      this.calendarMonth = new Date(
        this.calendarMonth.getFullYear(),
        this.calendarMonth.getMonth() + 1,
        1
      );
      this.renderCalendarPopover();
    });

    // Weekdays (Mon–Sun)
    const weekStartDay = this.getSettings().weekStartDay;
    const weekdays =
      weekStartDay === 0
        ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
        : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const weekdaysRow = popover.createDiv({ cls: "hm-jv-cal-weekdays" });
    for (const wd of weekdays) {
      weekdaysRow.createDiv({ cls: "hm-jv-cal-weekday", text: wd });
    }

    // 6-row grid (42 days) starting on the configured first day of the week
    const grid = popover.createDiv({ cls: "hm-jv-cal-grid" });
    const firstOfMonth = new Date(
      this.calendarMonth.getFullYear(),
      this.calendarMonth.getMonth(),
      1
    );
    const gridStart = getWeekStart(firstOfMonth, weekStartDay);
    const targetMonth = this.calendarMonth.getMonth();
    const todayStr = formatDate(new Date());
    const selectedStr = formatDate(this.selectedDate);
    const journalDates = new Set(
      getJournalFiles(this.app, this.getSettings().journalFolder).map((f) => f.basename)
    );

    for (let i = 0; i < 42; i++) {
      const day = new Date(gridStart);
      day.setDate(gridStart.getDate() + i);
      const dateStr = formatDate(day);

      const cell = grid.createEl("button", {
        cls: "hm-jv-cal-day",
        text: String(day.getDate()),
        attr: { type: "button", title: dateStr },
      });
      if (day.getMonth() !== targetMonth) cell.addClass("is-outside");
      if (dateStr === todayStr) cell.addClass("is-today");
      if (dateStr === selectedStr) cell.addClass("is-selected");
      if (journalDates.has(dateStr)) cell.addClass("has-entry");

      cell.addEventListener("click", () => void this.selectDate(day));
    }
  }

  private async renderBody(): Promise<void> {
    if (!this.bodyEl) return;
    this.bodyEl.empty();
    this.editorEl = null;
    this.statusEl = null;

    const dateStr = formatDate(this.selectedDate);
    const file =
      findJournalFile(this.app, this.selectedDate, this.getSettings().journalFolder) ??
      null;
    this.currentFile = file;

    const doc = this.bodyEl.createDiv({ cls: "hm-jv-doc" });

    // Date heading & actions
    const docHeader = doc.createDiv({ cls: "hm-jv-doc-header" });
    const titleWrap = docHeader.createDiv({ cls: "hm-jv-title-wrap" });
    const weekdayLabel = this.selectedDate.toLocaleDateString("en-US", {
      weekday: "long",
    });
    const shortDateLabel = this.selectedDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const isToday = formatDate(this.selectedDate) === formatDate(new Date());
    titleWrap.createDiv({
      cls: `hm-jv-weekday-label${isToday ? " is-today" : ""}`,
      text: weekdayLabel,
    });
    titleWrap.createEl("h1", { cls: "hm-jv-title", text: shortDateLabel });

    const actions = docHeader.createDiv({ cls: "hm-jv-actions" });
    this.statusEl = actions.createSpan({ cls: "hm-jv-status", text: file ? "" : "New" });

    if (!file && (this.getSettings().journalTemplate.trim() || getDailyNotesConfig(this.app).template)) {
      const tplBtn = actions.createEl("button", {
        cls: "hm-jv-action-btn",
        text: "Use template",
        attr: { type: "button" },
      });
      tplBtn.addEventListener("click", () => void this.applyTemplate());
    }

    const modeBtn = actions.createEl("button", {
      cls: "hm-jv-action-btn",
      attr: { type: "button", title: this.mode === "edit" ? "Preview" : "Edit" },
    });
    const modeIcon = modeBtn.createSpan({ cls: "hm-jv-btn-icon" });
    setIcon(modeIcon, this.mode === "edit" ? "book-open" : "pencil");
    modeBtn.createSpan({ text: this.mode === "edit" ? "Preview" : "Edit" });
    modeBtn.addEventListener("click", () => {
      void (async () => {
        await this.flushSave();
        this.mode = this.mode === "edit" ? "preview" : "edit";
        await this.renderBody();
      })();
    });

    if (file) {
      const openBtn = actions.createEl("button", {
        cls: "hm-jv-icon-btn",
        attr: { type: "button", "aria-label": "Open in note tab", title: "Open in note tab" },
      });
      setIcon(openBtn, "external-link");
      openBtn.addEventListener("click", () => {
        const leaf = this.app.workspace.getLeaf("tab");
        void leaf.openFile(file);
      });
    }

    const content = file ? await this.app.vault.cachedRead(file) : "";

    if (this.mode === "preview") {
      const previewEl = doc.createDiv({ cls: "hm-jv-preview markdown-rendered" });
      if (!content.trim()) {
        previewEl.createDiv({
          cls: "hm-jv-empty-preview",
          text: "No journal entry for this date yet. Switch to edit to start writing.",
        });
      } else {
        const comp = this.resetPreviewComponent();
        await MarkdownRenderer.render(
          this.app,
          content,
          previewEl,
          file?.path ?? "",
          comp
        );
      }
      return;
    }

    this.unloadPreviewComponent();

    // Direct editable Markdown area
    const textarea = doc.createEl("textarea", {
      cls: "hm-jv-editor",
      attr: {
        placeholder: `Write your journal for ${dateStr}...`,
        spellcheck: "true",
      },
    });
    textarea.value = content;
    this.editorEl = textarea;

    const autoResize = () => {
      textarea.setCssProps({ height: "" });
      textarea.setCssProps({ height: `${Math.max(420, textarea.scrollHeight)}px` });
    };
    autoResize();

    textarea.addEventListener("input", () => {
      autoResize();
      this.pendingContent = textarea.value;
      this.setStatus("Saving...");
      this.scheduleSave();
    });

    textarea.addEventListener("blur", () => {
      void this.flushSave();
    });
  }

  private async applyTemplate(): Promise<void> {
    const dateStr = formatDate(this.selectedDate);
    const settings = this.getSettings();
    const tpl = (await readDailyTemplate(this.app, dateStr, settings.journalTemplate)) ?? "";
    const file = await ensureJournalFile(this.app, this.selectedDate, tpl, {
      journalFolder: settings.journalFolder,
      journalTemplate: settings.journalTemplate,
    });
    this.currentFile = file;
    this.mode = "edit";
    this.renderWeekStrip();
    await this.renderBody();
  }

  private setStatus(text: string): void {
    if (this.statusEl) {
      this.statusEl.setText(text);
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.flushSave();
    }, 400);
  }

  private async flushSave(): Promise<void> {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.pendingContent === null) return;

    const content = this.pendingContent;
    this.pendingContent = null;
    const dateSnapshot = new Date(this.selectedDate);

    this.isSaving = true;
    try {
      let file = this.currentFile;
      if (!file) {
        if (!content.trim()) {
          this.setStatus("New");
          return;
        }
        const settings = this.getSettings();
        file = await ensureJournalFile(this.app, dateSnapshot, content, {
          journalFolder: settings.journalFolder,
          journalTemplate: settings.journalTemplate,
        });
        this.currentFile = file;
        this.renderWeekStrip();
      } else {
        await this.app.vault.process(file, () => content);
      }
      this.setStatus("Saved");
    } finally {
      this.isSaving = false;
    }
  }
}
