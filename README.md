# Lexical Labyrinth

Lexical Labyrinth is now a Vite + React explorer for a large synonym graph rendered with Cytoscape.js.

## Run

```bash
npm install
npm run dev
```

The production graph data is already provided as compressed lazy-loaded assets in `public/data`. To rebuild it when a source dataset is available:

```bash
python build_graph.py --csv synonyms.csv --out-dir public/data
```

For a quick small-data test:

```bash
npm run data:sample
```

## Windows EXE

The application can be distributed as a standalone portable Windows executable. It includes the React build and compressed synonym graph data, so the recipient does not need Node.js or an internet connection for exploration.

```bash
npm install
npm run desktop:dist
```

The output is created at:

```text
release/Lexical-Labyrinth-0.3.0-Portable.exe
```

For a local desktop test before packaging:

```bash
npm run desktop:preview
```

### Publishing Through GitHub

Commit the source files to GitHub, rather than committing generated `.exe` binaries. The included `.github/workflows/windows-release.yml` workflow:

- Builds a downloadable Windows artifact when run manually from the Actions tab.
- Publishes the portable `.exe` to a GitHub Release when a version tag such as `v0.3.0` is pushed.

Example release commands after the repository is connected to GitHub:

```bash
git tag v0.3.0
git push origin v0.3.0
```

### Sharing on LinkedIn

LinkedIn posts do not accept Windows `.exe` uploads. Publish the portable executable through a GitHub Release, then attach a screenshot or short demo video to the LinkedIn post and include the Release download link.

## Features

- Search and click-to-expand graph navigation with depth and neighbor limits.
- POS coloring and live POS visibility filters.
- Hub filtering and connected, rare, or hub-oriented random exploration.
- Persistent local favorites.
- Trail history with JSON export and import.
- Fit and zoom controls with label-aware, wrapping node boxes so long words remain visible.
- Triple-click a graph word to search Google for its Turkish meaning and three English example sentences.

## Data Loading

The former standalone prototype embedded roughly 24 MB of JSON in its HTML. The React application uses:

- `public/data/index.json.gz`: a compressed term/POS/degree/shard index loaded for search.
- `public/data/neighborhoods/*.json.gz`: 64 compressed neighborhood shards fetched only as exploration needs them.

The migrated full graph contains 151,546 terms and 228,851 navigable links. The generated compressed assets total about 5.7 MB, while the initial index is about 1.27 MB.

## Structure

- `src/App.jsx`: application state and exploration behavior.
- `src/components/GraphStage.jsx`: Cytoscape canvas and layout/scale behavior.
- `src/lib/graphData.js`: compressed asset loading and shard cache.
- `src/styles.css`: responsive application UI.
- `build_graph.py`: CSV to compressed-asset build pipeline.
