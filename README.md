# Heptabase Mode for Obsidian

[![Release](https://img.shields.io/github/v/release/HongjianTang/obsidian-heptabase-mode?style=flat-square)](https://github.com/HongjianTang/obsidian-heptabase-mode/releases)
[![Obsidian Min Version](https://img.shields.io/badge/Obsidian-1.7.2%2B-7c3aed?style=flat-square)](https://obsidian.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

Bring a Heptabase-inspired visual workspace directly into Obsidian—built on top of your existing local Markdown and `.canvas` files with zero cloud lock-in. Free, open-source, and non-destructive: organize daily journals, tasks, cards, whiteboards, and tags in one cohesive flow without migrating your vault.

> **Disclaimer:** Heptabase Mode is an independent, unofficial community plugin and is not affiliated with, endorsed by, or connected to Heptabase.

![Heptabase Mode workspace overview](assets/hero-workspace.png)

---

## Core Features

### Unified Workspace Navigation & Tab Groups
Switch smoothly between **Journal**, **Todo** (with a live open-task badge), **Card Library**, **Canvas**, and **Tags** from the dedicated left sidebar. Optionally enable **Tab Groups** in settings to organize open notes, canvases, and tags right inside the sidebar.

![Sidebar navigation demo](assets/demo-sidebar-navigation.gif)

### Card Library with Multi-Dimensional Filtering
Browse your vault as a visual card grid with instant search and composable filters—filter by **Card type**, **Created by**, **Tags**, **Whiteboards** (`.canvas`), **Uncategorized**, or custom property rules.

![Card Library filtering demo](assets/demo-card-library-filter.gif)

### Calendar-Driven Daily Journal
Capture daily thoughts and review past entries through an integrated week strip and monthly calendar. Works with your configured journal folder and supports custom or Obsidian Daily Notes templates.

![Journal calendar demo](assets/demo-journal-calendar.gif)

### Persistent Right Sidebar (`Notes`)
Pin and work with multiple reference notes side by side without leaving your current whiteboard or card library. Toggle between Preview and Edit modes, drag files out into the main workspace, or right-click any Markdown file to choose **Open in right sidebar**.

![Right sidebar notes demo](assets/demo-right-sidebar-notes.gif)

### Also Included
- **Todo**: Aggregates checkboxes across your Markdown notes with search, status filters, and grouping options.
- **Canvas**: Dedicated browser for `.canvas` whiteboards with search, grouping, and collapsible structure.
- **Tags**: Hierarchical tag explorer with search, subtag inclusion toggle, property filtering, and manual refresh.

---

## Installation

### Option 1: Install via BRAT (Recommended)

While **Heptabase Mode** is in review for the official Obsidian Community Plugins directory, [BRAT (Beta Reviewers Auto-update Tester)](https://github.com/TfTHacker/obsidian42-brat) is the fastest way to install and receive automatic updates:

1. In Obsidian, go to **Settings → Community plugins → Browse**, search for **BRAT**, install it, and enable it.
2. Open **Settings → BRAT** and click **Add Beta plugin**.
3. Enter the repository path:
   ```text
   HongjianTang/obsidian-heptabase-mode
   ```
4. Click **Add Plugin** and wait for the confirmation notice.
5. Go to **Settings → Community plugins**, find **Heptabase Mode**, and toggle it **On**.

### Option 2: Obsidian Community Plugins

Once published to the official store, you will be able to install directly from **Settings → Community plugins → Browse** by searching for **Heptabase Mode**.

### Option 3: Manual Installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest GitHub Release](https://github.com/HongjianTang/obsidian-heptabase-mode/releases/latest).
2. Create the folder `.obsidian/plugins/heptabase-mode/` inside your vault and copy the three files into it.
3. Reload Obsidian and enable **Heptabase Mode** under **Settings → Community plugins**.

---

## Quick Start & Commands

Click the **Open Heptabase Mode** ribbon icon (layers icon) in the left ribbon, or run any command from the Command Palette (`Cmd/Ctrl + P`):

| Command | Description |
| --- | --- |
| `Open sidebar` | Open the left Heptabase Mode navigation sidebar |
| `Open right sidebar` | Open the right-side persistent `Notes` sidebar |
| `Open current note in right sidebar` | Pin the active Markdown note into the right sidebar |
| `Open journal` | Jump directly to the calendar-driven Journal view |
| `Open todo` | Open the aggregated Todo view |
| `Open card library` | Open the searchable Card Library grid |
| `Open canvas` | Open the `.canvas` whiteboards browser |
| `Open tags` | Open the hierarchical Tags explorer |

You can also right-click any Markdown file in the file explorer and select **Open in right sidebar**.

---

## FAQ

**Does Heptabase Mode modify my Markdown files or lock me into a custom format?**
No. Everything reads from your standard local Markdown (`.md`) and Obsidian Canvas (`.canvas`) files. If you ever disable or uninstall the plugin, all of your notes remain untouched.

**Will it work with my existing Daily Notes setup?**
Yes. You can configure your **Journal folder** and **Journal template path** in plugin settings, or leave the template path empty to automatically inherit Obsidian's built-in Daily Notes template setting.

**Does it support mobile?**
Yes. `isDesktopOnly` is set to `false` and the plugin supports Obsidian `1.7.2+` across desktop and mobile.

**How do I customize the workspace behavior?**
Open **Settings → Heptabase Mode** to configure Tab Groups, default startup tab, auto-open sidebars, default Preview/Edit modes, Journal week start day, and Card Library pagination.

---

## Roadmap

- [ ] Official listing in the Obsidian Community Plugins directory
- [ ] Additional Card Library sorting, saved filter views, and keyboard shortcuts
- [ ] Enhanced visual polish across popular Obsidian community themes and mobile layouts
- [ ] Performance optimizations for very large vaults (10,000+ notes)

---

## Feedback & Community

Have a bug report, feature idea, or workflow suggestion?

- **Bug reports & feature requests:** [Open a GitHub Issue](https://github.com/HongjianTang/obsidian-heptabase-mode/issues)
- **General feedback & questions:** Start a thread in [GitHub Issues](https://github.com/HongjianTang/obsidian-heptabase-mode/issues) (or Discussions once enabled on this repository)

If you find Heptabase Mode useful, consider starring the repository to help others discover it.

---

## Development

```bash
npm install
npm run dev    # watch mode
npm run build  # type-check and production build
npm run lint   # run ESLint
```

## License

[MIT](LICENSE)
