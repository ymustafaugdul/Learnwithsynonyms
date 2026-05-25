import { useEffect, useMemo, useRef, useState } from "react";
import GraphStage from "./components/GraphStage";
import { loadIndex, loadNeighborhood, POS_OPTIONS, primaryPos } from "./lib/graphData";

const MAX_VISIBLE_NODES = 300;
const DEFAULT_POS_FILTERS = Object.fromEntries(POS_OPTIONS.map(({ id }) => [id, true]));

function readableNumber(value) {
  return typeof value === "number" ? value.toLocaleString() : "-";
}

function labelDimensions(term, degree) {
  const charactersPerLine = 23;
  const lines = Math.min(3, Math.ceil(term.length / charactersPerLine));
  const width = Math.min(248, Math.max(92, Math.min(term.length, charactersPerLine) * 8.1 + 38));
  const height = Math.max(52, lines * 20 + 28);
  const fontSize = Math.min(17, 13 + Math.log2(Math.max(1, degree)) * 0.45);
  return { width, height, textWidth: width - 26, fontSize };
}

function edgeKey(first, second) {
  return [first, second].sort((a, b) => a.localeCompare(b)).join("\u0000");
}

function saveJson(payload, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
  );
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function googleMeaningSearchUrl(term) {
  const url = new URL("https://www.google.com/search");
  const searchTerm = `${term.charAt(0).toUpperCase()}${term.slice(1)} anlamı üç örnek İngilizce cümle`;
  url.searchParams.set("q", searchTerm);
  return url.toString();
}

export default function App() {
  const [activeView, setActiveView] = useState("graph");
  const [index, setIndex] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedTerm, setSelectedTerm] = useState("");
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [trail, setTrail] = useState([]);
  const [status, setStatus] = useState("Loading compressed dictionary...");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [graphSession, setGraphSession] = useState(0);
  const [depth, setDepth] = useState(1);
  const [maxNeighbors, setMaxNeighbors] = useState(32);
  const [avoidHubs, setAvoidHubs] = useState(true);
  const [hubThreshold, setHubThreshold] = useState(85);
  const [randomMode, setRandomMode] = useState("connected");
  const [posFilters, setPosFilters] = useState(DEFAULT_POS_FILTERS);
  const [favorites, setFavorites] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("lexical-labyrinth:favorites")) || [];
    } catch {
      return [];
    }
  });

  const graphRef = useRef({ nodes: new Map(), edges: new Set() });
  const stageRef = useRef(null);
  const importRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    loadIndex()
      .then((loaded) => {
        setIndex(loaded);
        setStatus(`Ready to explore ${readableNumber(loaded.stats.nodes)} terms. Search for a word or take a random turn.`);
      })
      .catch((error) => {
        setLoadError(error.message);
        setStatus("The graph index could not be opened.");
      });
  }, []);

  useEffect(() => {
    localStorage.setItem("lexical-labyrinth:favorites", JSON.stringify(favorites));
  }, [favorites]);

  const terms = useMemo(() => Object.keys(index?.terms || {}), [index]);
  const canonicalTerms = useMemo(
    () => new Map(terms.map((term) => [term.toLowerCase(), term])),
    [terms],
  );

  function canonical(raw) {
    return canonicalTerms.get(String(raw).trim().toLowerCase()) || null;
  }

  function isAllowedByPos(term) {
    const positions = index?.terms[term]?.p || [];
    return !positions.length || positions.some((pos) => posFilters[pos] !== false);
  }

  useEffect(() => {
    if (index && selectedTerm && !isAllowedByPos(selectedTerm)) {
      setStatus(`"${selectedTerm}" is hidden by the active part-of-speech filters.`);
    }
  }, [index, posFilters, selectedTerm]);

  function chooseNeighbors(record) {
    const visible = record.neighbors.filter((term) => {
      const metadata = index.terms[term];
      if (!metadata || !isAllowedByPos(term)) {
        return false;
      }
      return !avoidHubs || metadata.d <= hubThreshold;
    });
    visible.sort((left, right) => {
      const difference = index.terms[left].d - index.terms[right].d;
      return avoidHubs ? difference || left.localeCompare(right) : -difference || left.localeCompare(right);
    });
    return visible.slice(0, maxNeighbors);
  }

  function addNode(term) {
    const graph = graphRef.current;
    if (graph.nodes.size >= MAX_VISIBLE_NODES && !graph.nodes.has(term)) {
      return false;
    }
    graph.nodes.set(term, index.terms[term]);
    return true;
  }

  function addEdge(first, second) {
    if (graphRef.current.nodes.has(first) && graphRef.current.nodes.has(second)) {
      graphRef.current.edges.add(edgeKey(first, second));
    }
  }

  async function expand(
    rawTerm,
    requestedDepth = depth,
    { addToTrail = true, replaceCanvas = false } = {},
  ) {
    const term = canonical(rawTerm);
    if (!index || !term) {
      setStatus(`No dictionary match for "${rawTerm}".`);
      return;
    }

    setActiveView("graph");
    setBusy(true);
    try {
      const rootRecord = await loadNeighborhood(term, index);
      if (!rootRecord) {
        throw new Error(`No neighborhood data exists for ${term}.`);
      }

      if (replaceCanvas) {
        graphRef.current.nodes.clear();
        graphRef.current.edges.clear();
        setGraphSession((value) => value + 1);
      }

      if (!isAllowedByPos(term)) {
        setSelectedTerm(term);
        setSelectedRecord(rootRecord);
        setQuery(term);
        if (addToTrail) {
          setTrail((current) => [...current.filter((item) => item !== term), term].slice(-60));
        }
        setStatus(`"${term}" is hidden by the active part-of-speech filters.`);
        setRevision((value) => value + 1);
        return;
      }

      addNode(term);
      const queue = [{ term, record: rootRecord, level: 0 }];
      const visited = new Set([term]);
      let firstHopShown = 0;
      while (queue.length) {
        const current = queue.shift();
        if (current.level >= requestedDepth) {
          continue;
        }
        const neighbors = chooseNeighbors(current.record);
        if (current.level === 0) {
          firstHopShown = neighbors.length;
        }
        for (const neighbor of neighbors) {
          if (!addNode(neighbor)) {
            continue;
          }
          addEdge(current.term, neighbor);
          if (!visited.has(neighbor) && current.level + 1 < requestedDepth) {
            visited.add(neighbor);
            const nextRecord = await loadNeighborhood(neighbor, index);
            if (nextRecord) {
              queue.push({ term: neighbor, record: nextRecord, level: current.level + 1 });
            }
          }
        }
      }

      setSelectedTerm(term);
      setSelectedRecord(rootRecord);
      setQuery(term);
      if (addToTrail) {
        setTrail((current) => [...current.filter((item) => item !== term), term].slice(-60));
      }
      const omitted = Math.max(0, rootRecord.neighbors.length - firstHopShown);
      const capped = graphRef.current.nodes.size >= MAX_VISIBLE_NODES ? " Canvas limit reached." : "";
      setStatus(`Showing ${firstHopShown} links from "${term}". ${omitted} hidden by limits or filters.${capped}`);
      setRevision((value) => value + 1);
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  const suggestions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle || !index) {
      return [];
    }
    const hits = [];
    const exact = canonicalTerms.get(needle);
    if (exact) {
      hits.push(exact);
    }
    for (const term of terms) {
      if (hits.length >= 8) break;
      if (term !== exact && term.toLowerCase().startsWith(needle)) hits.push(term);
    }
    for (const term of terms) {
      if (hits.length >= 8) break;
      if (!hits.includes(term) && term.toLowerCase().includes(needle)) hits.push(term);
    }
    return hits;
  }, [canonicalTerms, index, query, terms]);

  const elements = useMemo(() => {
    if (!index) {
      return [];
    }
    const selectedIsVisible = !selectedTerm || isAllowedByPos(selectedTerm);
    const displayedTerms = new Set(
      selectedIsVisible
        ? [...graphRef.current.nodes.keys()].filter((term) => isAllowedByPos(term))
        : [],
    );
    const nodes = [...graphRef.current.nodes.entries()]
      .filter(([term]) => displayedTerms.has(term))
      .map(([term, metadata]) => ({
      data: {
        id: term,
        term,
        label: term,
        pos: primaryPos(metadata.p.filter((pos) => posFilters[pos] !== false)),
        ...labelDimensions(term, metadata.d),
      },
      classes: favorites.includes(term) ? "favorite" : "",
      }));
    const edges = [...graphRef.current.edges]
      .map((key) => key.split("\u0000"))
      .filter(([source, target]) => displayedTerms.has(source) && displayedTerms.has(target))
      .map(([source, target]) => ({
        data: {
          id: `edge:${encodeURIComponent(source)}::${encodeURIComponent(target)}`,
          source,
          target,
        },
      }));
    return [...nodes, ...edges];
  }, [favorites, index, posFilters, revision, selectedTerm]);

  function clearCanvas() {
    graphRef.current.nodes.clear();
    graphRef.current.edges.clear();
    setSelectedTerm("");
    setSelectedRecord(null);
    setGraphSession((value) => value + 1);
    setRevision((value) => value + 1);
    setStatus("Canvas cleared. Your trail and favorites are still available.");
  }

  function startNewSearch() {
    setActiveView("graph");
    clearCanvas();
    setQuery("");
    searchRef.current?.focus();
  }

  function toggleFavorite(term) {
    setFavorites((current) =>
      current.includes(term) ? current.filter((item) => item !== term) : [...current, term].sort(),
    );
  }

  function openMeaningSearch(term) {
    const searchWindow = window.open(googleMeaningSearchUrl(term), "_blank");
    if (!searchWindow) {
      setStatus("Google search could not be opened. Allow pop-ups for this page.");
    } else {
      searchWindow.opener = null;
    }
  }

  function pickRandom() {
    if (!index) return;
    const options = terms.filter((term) => {
      const degree = index.terms[term].d;
      if (!isAllowedByPos(term)) return false;
      if (randomMode === "rare") return degree > 0 && degree <= 4;
      if (randomMode === "hub") return degree >= hubThreshold;
      return degree > 0;
    });
    if (!options.length) {
      setStatus("No random terms satisfy the current filters.");
      return;
    }
    expand(options[Math.floor(Math.random() * options.length)], 1, { replaceCanvas: true });
  }

  function exportTrail() {
    saveJson(
      {
        format: "lexical-labyrinth-trail",
        version: 1,
        exportedAt: new Date().toISOString(),
        trail,
        favorites,
      },
      "lexical-labyrinth-trail.json",
    );
  }

  async function importTrail(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !index) return;
    try {
      const payload = JSON.parse(await file.text());
      const imported = Array.isArray(payload) ? payload : payload.trail;
      if (!Array.isArray(imported)) throw new Error("Trail file has no trail array.");
      const validTrail = imported.map(canonical).filter(Boolean).slice(-60);
      if (!validTrail.length) throw new Error("No trail terms were found in this dictionary.");
      setTrail(validTrail);
      if (Array.isArray(payload.favorites)) {
        setFavorites(payload.favorites.map(canonical).filter(Boolean));
      }
      await expand(validTrail[validTrail.length - 1], 1, {
        addToTrail: false,
        replaceCanvas: true,
      });
      setStatus(`Imported a trail with ${validTrail.length} stops.`);
    } catch (error) {
      setStatus(`Import failed: ${error.message}`);
    }
  }

  const stats = index?.stats || {};
  const directWords = selectedRecord?.direct?.length
    ? selectedRecord.direct
    : selectedRecord?.neighbors || [];
  const shownNodeCount = elements.filter((element) => element.data.term).length;
  const shownEdgeCount = elements.length - shownNodeCount;
  const degreeProfile = !selectedRecord
    ? "Choose a word to inspect it."
    : selectedRecord.degree >= hubThreshold
      ? "High-traffic hub"
      : selectedRecord.degree <= 4
        ? "Rare turn"
        : "Connected word";
  const strongestConnections = [...directWords]
    .sort((left, right) => (index?.terms[right]?.d || 0) - (index?.terms[left]?.d || 0))
    .slice(0, 8);
  const selectedPos = selectedRecord?.pos || [];

  return (
    <div className="app-frame">
      <div className="ambient-orb orb-blue" />
      <div className="ambient-orb orb-green" />
      <header className="topbar">
        <div className="wordmark">
          <span className="cloud-mark" aria-hidden="true" />
          <h1>Lexical Labyrinth</h1>
        </div>
        <div className="header-actions">
          <div className="header-search">
            <input
              ref={searchRef}
              id="word-search"
              aria-label="Search a word"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && expand(query, depth, { replaceCanvas: true })}
              placeholder="Search a word..."
              autoComplete="off"
            />
            <button className="search-submit" onClick={() => expand(query, depth, { replaceCanvas: true })} aria-label="Explore word">Search</button>
            {!!suggestions.length && query.trim().toLowerCase() !== selectedTerm.toLowerCase() && (
              <div className="suggestions">
                {suggestions.map((term) => (
                  <button key={term} className="chip" onClick={() => expand(term, depth, { replaceCanvas: true })}>{term}</button>
                ))}
              </div>
            )}
          </div>
          <div className="random-control">
            <select aria-label="Random word mode" value={randomMode} onChange={(event) => setRandomMode(event.target.value)}>
              <option value="connected">Connected</option>
              <option value="rare">Rare</option>
              <option value="hub">Hubs</option>
            </select>
            <button className="secondary random-button" onClick={pickRandom}>Random Word</button>
          </div>
        </div>
      </header>

      <div className={`app-shell ${activeView === "graph" ? "" : "feature-shell"}`}>
        <aside className="control-panel">
          <header className="tool-brand">
            <div className="maze-mark">◎</div>
            <div>
              <strong>Explorer Tools</strong>
              <p>Lexical Navigator</p>
            </div>
          </header>
          <nav className="tool-nav" aria-label="Workspace views">
            <button className={activeView === "graph" ? "active" : ""} onClick={() => setActiveView("graph")}>Knowledge Graph</button>
            <button className={activeView === "stats" ? "active" : ""} onClick={() => setActiveView("stats")}>Word Stats</button>
            <button className={activeView === "trails" ? "active" : ""} onClick={() => setActiveView("trails")}>Trail History</button>
            <button className={activeView === "bookmarks" ? "active" : ""} onClick={() => setActiveView("bookmarks")}>
              Bookmarks <span>{favorites.length}</span>
            </button>
          </nav>

          <section className="stats" aria-label="Dataset statistics">
            <div><strong>{readableNumber(stats.nodes)}</strong><span>terms</span></div>
            <div><strong>{readableNumber(stats.undirected_links_for_navigation)}</strong><span>links</span></div>
            <div><strong>{readableNumber(stats.direct_edges)}</strong><span>direct</span></div>
          </section>

          <section className="control-block glass-pane">
            <div className="field-header"><span>Connection Depth</span><strong>{depth}</strong></div>
            <input type="range" min="1" max="2" value={depth} onChange={(event) => setDepth(Number(event.target.value))} />
            <div className="field-header"><span>Graph Density</span><strong>{maxNeighbors}</strong></div>
            <input type="range" min="5" max="80" value={maxNeighbors} onChange={(event) => setMaxNeighbors(Number(event.target.value))} />
            <label className="toggle">
              <input type="checkbox" checked={avoidHubs} onChange={(event) => setAvoidHubs(event.target.checked)} />
              <span>Auto-Refine hubs</span>
            </label>
            {avoidHubs && (
              <>
                <div className="field-header"><span>Hub threshold</span><strong>{hubThreshold}+</strong></div>
                <input type="range" min="20" max="180" value={hubThreshold} onChange={(event) => setHubThreshold(Number(event.target.value))} />
              </>
            )}
          </section>

          <section className="control-block pos-block">
            <div className="label no-margin">Parts of speech</div>
            <div className="pos-filters">
              {POS_OPTIONS.map(({ id, label, color }) => (
                <label className="pos-toggle" key={id}>
                  <input
                    type="checkbox"
                    checked={posFilters[id]}
                    onChange={() => setPosFilters((current) => ({ ...current, [id]: !current[id] }))}
                  />
                  <span style={{ "--pos-color": color }} />
                  {label}
                </label>
              ))}
            </div>
          </section>

          <div className="sidebar-spacer" />
          <div className="sidebar-footer">
            <button className="primary new-search" onClick={startNewSearch}>+ &nbsp; Start New Search</button>
          </div>
        </aside>

        {activeView === "graph" ? (
          <>
        <main className="canvas-panel">
          <span className={busy ? "status busy" : "status"}>{loadError || status}</span>
          <GraphStage
            ref={stageRef}
            elements={elements}
            graphSession={graphSession}
            selectedTerm={selectedTerm}
            onNodeClick={(term) => expand(term, depth)}
            onNodeTripleClick={openMeaningSearch}
            empty={!elements.length}
          />
          <div className="canvas-toolbar glass-pane">
            <button onClick={() => stageRef.current?.zoomIn()} aria-label="Zoom in">+</button>
            <button onClick={() => stageRef.current?.zoomOut()} aria-label="Zoom out">-</button>
            <button className="fit" onClick={() => stageRef.current?.fit()}>◎ &nbsp; Recenter View</button>
            <button className="clear" onClick={clearCanvas}>Clear</button>
          </div>
        </main>

        <aside className="details-panel">
          <section className="detail-card glass-pane">
          {selectedRecord ? (
            <>
            <div className="word-header">
              <div>
                <div className="selected-badge">Selected</div>
                <h2>{selectedTerm}</h2>
              </div>
              <button
                className={favorites.includes(selectedTerm) ? "favorite active" : "favorite"}
                onClick={() => toggleFavorite(selectedTerm)}
                aria-label="Toggle favorite"
              >
                {favorites.includes(selectedTerm) ? "Starred" : "Star"}
              </button>
            </div>
            <div className="word-metadata">
              <span>{selectedRecord.pos.join(", ") || "unknown"}</span>
              <span>{selectedRecord.degree} connections</span>
              <span>{selectedRecord.direct.length} direct</span>
            </div>
            <div className="subheading">Synonyms and connections</div>
            <div className="term-list">
              {directWords.slice(0, 72).map((term) => (
                <button className="term-card" key={term} onClick={() => expand(term, 1)}>
                  <span>{term}</span><small>{index?.terms[term]?.d ?? 0}</small>
                </button>
              ))}
            </div>
            <button className="primary expand-button" onClick={() => expand(selectedTerm, depth)}>Explore Connections &nbsp; →</button>
          </>
        ) : (
          <p className="muted detail-empty">Choose a word to inspect its neighborhood.</p>
        )}
          </section>
          <section className="trail-card glass-pane">
          <div className="trail-header">
          <div>
            <div className="trail-title">↶ &nbsp; Trail History</div>
            <strong>{trail.length} stops</strong>
          </div>
          <div className="trail-actions">
            <button onClick={exportTrail} disabled={!trail.length}>Export</button>
            <button onClick={() => importRef.current?.click()}>Import</button>
            <input ref={importRef} type="file" accept="application/json" hidden onChange={importTrail} />
          </div>
        </div>
        <div className="trail-list">
          {[...trail].reverse().map((term, indexOfTerm) => (
            <button key={`${term}-${indexOfTerm}`} onClick={() => expand(term, 1)}>
              <span className="trail-index">{trail.length - indexOfTerm}</span>
              <span>{term}</span>
            </button>
          ))}
        </div>
          </section>
        </aside>
          </>
        ) : (
          <main className="feature-panel">
            {activeView === "stats" && (
              <section className="feature-view">
                <div className="feature-header">
                  <div>
                    <div className="eyebrow">Word Stats</div>
                    <h2>{selectedTerm || "No selected word"}</h2>
                    <p>{degreeProfile}</p>
                  </div>
                  <button className="primary feature-return" onClick={() => setActiveView("graph")}>Back to Graph</button>
                </div>
                {selectedRecord ? (
                  <>
                    <div className="metric-grid">
                      <article className="glass-pane metric-card"><strong>{selectedRecord.degree}</strong><span>Total connections</span></article>
                      <article className="glass-pane metric-card"><strong>{selectedRecord.direct.length}</strong><span>Direct synonyms</span></article>
                      <article className="glass-pane metric-card"><strong>{shownNodeCount}</strong><span>Visible words</span></article>
                      <article className="glass-pane metric-card"><strong>{shownEdgeCount}</strong><span>Visible links</span></article>
                    </div>
                    <div className="analysis-grid">
                      <article className="glass-pane analysis-card">
                        <h3>Part of Speech</h3>
                        <div className="pos-breakdown">
                          {POS_OPTIONS.map(({ id, label, color }) => (
                            <div className={selectedPos.includes(id) ? "present" : ""} key={id}>
                              <span style={{ "--pos-color": color }} />
                              <b>{label}</b>
                              <small>{selectedPos.includes(id) ? "present" : "not listed"}</small>
                            </div>
                          ))}
                        </div>
                      </article>
                      <article className="glass-pane analysis-card">
                        <h3>Strongest Connections</h3>
                        <div className="rank-list">
                          {strongestConnections.map((term, itemIndex) => (
                            <button key={term} onClick={() => expand(term, 1, { replaceCanvas: true })}>
                              <span>{itemIndex + 1}</span>
                              <b>{term}</b>
                              <small>{index?.terms[term]?.d || 0} links</small>
                            </button>
                          ))}
                        </div>
                      </article>
                    </div>
                  </>
                ) : <div className="glass-pane empty-feature">Search for a word to see its connection profile.</div>}
              </section>
            )}
            {activeView === "trails" && (
              <section className="feature-view">
                <div className="feature-header">
                  <div>
                    <div className="eyebrow">Trail History</div>
                    <h2>Your explorations</h2>
                    <p>{trail.length} visited words in the current trail.</p>
                  </div>
                  <div className="feature-actions">
                    <button className="secondary" onClick={exportTrail} disabled={!trail.length}>Export Trail</button>
                    <button className="primary" onClick={() => importRef.current?.click()}>Import Trail</button>
                    <input ref={importRef} type="file" accept="application/json" hidden onChange={importTrail} />
                  </div>
                </div>
                <div className="glass-pane journey-card">
                  {trail.length ? trail.map((term, itemIndex) => (
                    <button className="journey-stop" key={`${term}-${itemIndex}`} onClick={() => expand(term, 1, { replaceCanvas: true })}>
                      <span>{itemIndex + 1}</span>
                      <div>
                        <strong>{term}</strong>
                        <small>{index?.terms[term]?.d || 0} dictionary connections</small>
                      </div>
                    </button>
                  )) : <div className="empty-feature">Your journey will appear here after you explore a word.</div>}
                </div>
              </section>
            )}
            {activeView === "bookmarks" && (
              <section className="feature-view">
                <div className="feature-header">
                  <div>
                    <div className="eyebrow">Bookmarks</div>
                    <h2>Saved words</h2>
                    <p>{favorites.length ? `${favorites.length} words ready to revisit.` : "Star a word in the graph to save it here."}</p>
                  </div>
                  <button className="primary feature-return" onClick={() => setActiveView("graph")}>Explore Graph</button>
                </div>
                {favorites.length ? (
                  <div className="bookmark-grid">
                    {favorites.map((term) => (
                      <article className="glass-pane bookmark-card" key={term}>
                        <div className="bookmark-star">Starred</div>
                        <h3>{term}</h3>
                        <p>{(index?.terms[term]?.p || []).join(", ") || "unknown"} · {index?.terms[term]?.d || 0} connections</p>
                        <div>
                          <button className="primary" onClick={() => expand(term, 1, { replaceCanvas: true })}>Explore</button>
                          <button className="remove-bookmark" onClick={() => toggleFavorite(term)}>Remove</button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="glass-pane empty-feature bookmark-empty">
                    <strong>No bookmarks yet</strong>
                    <span>Select a word in the graph and press Star to build your collection.</span>
                  </div>
                )}
              </section>
            )}
          </main>
        )}
      </div>
    </div>
  );
}
