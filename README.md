# Heptabase Mode

An unofficial Obsidian plugin that adds a Heptabase-inspired workspace mode using your local vault files.

> **Disclaimer:** This is an independent community project and is not affiliated with, endorsed by, or connected to Heptabase.

## Features

- **Left Sidebar (`Heptabase Mode`)**: Quick navigation across Journal, Todo, Card Library, Canvas, and Tags views, with an open task count badge.
- **Right Sidebar (`Notes`)**: Keep and switch between notes alongside your main workspace. Supports dragging files out and opening any Markdown note from the file context menu.
- **Journal**: Calendar-driven daily journal view for browsing and writing notes by date.
- **Todo**: Aggregated task view across Markdown notes with search, status filtering, and grouping options.
- **Card Library**: Searchable card view with filters by type, author, tag, and whiteboard (`.canvas`).
- **Canvas**: Browse and search `.canvas` whiteboards with grouping and collapsible structure.
- **Tags**: Hierarchical tag explorer with search, subtag inclusion toggle, property filtering, and refresh controls.

## Commands

- `Open sidebar`
- `Open right sidebar`
- `Open current note in right sidebar`
- `Open journal`
- `Open todo`
- `Open card library`
- `Open canvas`
- `Open tags`

You can also click the ribbon icon (`Open Heptabase Mode`) or right-click a Markdown file and choose `Open in right sidebar`.

## Installation

### From Obsidian Community Plugins
Once published, search for **Heptabase Mode** under **Settings → Community plugins → Browse**.

### Manual Installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub Release.
2. Copy them into your vault's `.obsidian/plugins/heptabase-mode/` folder.
3. Reload Obsidian and enable **Heptabase Mode** under **Settings → Community plugins**.

## Development

```bash
npm install
npm run dev    # watch mode
npm run build  # type-check and production build
```

## License

[MIT](LICENSE)
