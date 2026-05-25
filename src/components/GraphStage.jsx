import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

const GraphStage = forwardRef(function GraphStage(
  { elements, graphSession, selectedTerm, onNodeClick, onNodeTripleClick, empty },
  ref,
) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const clickHandlerRef = useRef(onNodeClick);
  const tripleClickHandlerRef = useRef(onNodeTripleClick);
  const tapSequenceRef = useRef({ count: 0, term: "", timestamp: 0 });
  const tapTimerRef = useRef(null);
  const sessionRef = useRef(-1);
  const [ready, setReady] = useState(false);

  clickHandlerRef.current = onNodeClick;
  tripleClickHandlerRef.current = onNodeTripleClick;

  useEffect(() => {
    let active = true;
    let cy;
    import("cytoscape").then(({ default: cytoscape }) => {
      if (!active) {
        return;
      }
      cy = cytoscape({
        container: containerRef.current,
        elements: [],
        minZoom: 0.04,
        maxZoom: 3.2,
        wheelSensitivity: 0.5,
        style: [
          {
            selector: "node",
            style: {
              label: "data(label)",
              width: "data(width)",
              height: "data(height)",
              shape: "round-rectangle",
              "font-family": "Inter, Arial, sans-serif",
              "font-size": "data(fontSize)",
              "font-weight": 600,
              "text-wrap": "wrap",
              "text-max-width": "data(textWidth)",
              "text-valign": "center",
              "text-halign": "center",
              color: "#0058bc",
              "background-color": "#f7faff",
              "border-color": "#ffffff",
              "border-width": 2,
              "shadow-blur": 18,
              "shadow-opacity": 0.13,
              "shadow-color": "#0058bc",
              "overlay-opacity": 0,
            },
          },
          { selector: "node[pos = 'noun']", style: { "background-color": "#e8f2ff", color: "#0058bc" } },
          { selector: "node[pos = 'verb']", style: { "background-color": "#e3ffe9", color: "#006e28" } },
          { selector: "node[pos = 'adjective']", style: { "background-color": "#f2ebff", color: "#6842a5" } },
          {
            selector: "node[pos = 'adverb']",
            style: { "background-color": "#fff2bf", color: "#705d00" },
          },
          {
            selector: "node.favorite",
            style: { "border-color": "#53e16f", "border-width": 3 },
          },
          {
            selector: "node:selected",
            style: {
              "background-color": "#0070eb",
              color: "#ffffff",
              "border-color": "#ffffff",
              "border-width": 4,
              "shadow-blur": 24,
              "shadow-opacity": 0.3,
              "shadow-color": "#0058bc",
            },
          },
          {
            selector: "edge",
            style: {
              width: 1.35,
              "line-color": "#b1d9eb",
              "curve-style": "bezier",
              "target-arrow-shape": "none",
              "overlay-opacity": 0,
            },
          },
        ],
      });
      cy.on("tap", "node", (event) => {
        const term = event.target.data("term");
        const timestamp = Date.now();
        const previous = tapSequenceRef.current;
        const isContinuingSequence = previous.term === term && timestamp - previous.timestamp <= 650;
        const count = isContinuingSequence ? previous.count + 1 : 1;
        tapSequenceRef.current = { count, term, timestamp };

        if (tapTimerRef.current) {
          window.clearTimeout(tapTimerRef.current);
        }
        if (count >= 3) {
          tapSequenceRef.current = { count: 0, term: "", timestamp: 0 };
          tripleClickHandlerRef.current?.(term);
        } else {
          tapTimerRef.current = window.setTimeout(() => {
            tapSequenceRef.current = { count: 0, term: "", timestamp: 0 };
            clickHandlerRef.current(term);
          }, 360);
        }
      });
      cyRef.current = cy;
      setReady(true);
    });
    return () => {
      active = false;
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
      }
      cy?.destroy();
    };
  }, []);

  useImperativeHandle(ref, () => ({
    fit: () => cyRef.current?.fit(undefined, 60),
    zoomIn: () => cyRef.current?.zoom({ level: cyRef.current.zoom() * 1.28 }),
    zoomOut: () => cyRef.current?.zoom({ level: cyRef.current.zoom() / 1.28 }),
  }));

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) {
      return;
    }

    const nextElements = new Map(elements.map((element) => [element.data.id, element]));
    const isNewSession = sessionRef.current !== graphSession;
    if (isNewSession) {
      sessionRef.current = graphSession;
      cy.elements().remove();
      cy.add(elements);
      if (elements.length) {
        cy.layout({
          name: "concentric",
          animate: false,
          fit: true,
          padding: 70,
          avoidOverlap: true,
          minNodeSpacing: 42,
          nodeDimensionsIncludeLabels: true,
          concentric: (node) => (node.id() === selectedTerm ? 2 : 1),
          levelWidth: () => 1,
        }).run();
      }
    } else {
      const existingIds = new Set(cy.elements().map((element) => element.id()));
      cy.elements()
        .filter((element) => !nextElements.has(element.id()))
        .remove();

      const newNodes = elements.filter(
        (element) => !existingIds.has(element.data.id) && element.data.term,
      );
      const newEdges = elements.filter(
        (element) => !existingIds.has(element.data.id) && !element.data.term,
      );
      const anchor = cy.getElementById(selectedTerm);
      const anchorPosition = anchor.length ? anchor.position() : { x: 0, y: 0 };
      const occupied = cy.nodes().map((node) => {
        const position = node.position();
        return {
          x: position.x,
          y: position.y,
          radius: Math.max(node.width(), node.height()) / 2 + 34,
        };
      });

      cy.add(newNodes);
      cy.add(newEdges);
      newNodes.forEach((element, index) => {
        const node = cy.getElementById(element.data.id);
        const nodeRadius = Math.max(node.width(), node.height()) / 2 + 34;
        let placement = anchorPosition;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const ringIndex = Math.floor(attempt / 12);
          const slot = (attempt + index * 5) % 12;
          const radius = 178 + ringIndex * 124;
          const angle = (Math.PI * 2 * slot) / 12;
          const candidate = {
            x: anchorPosition.x + Math.cos(angle) * radius,
            y: anchorPosition.y + Math.sin(angle) * radius,
          };
          placement = candidate;
          const isClear = occupied.every((position) => (
            Math.hypot(candidate.x - position.x, candidate.y - position.y)
              >= nodeRadius + position.radius
          ));
          if (isClear) {
            placement = candidate;
            break;
          }
        }
        node.position(placement);
        occupied.push({ ...placement, radius: nodeRadius });
      });
      if (newNodes.length) {
        cy.animate({
          fit: { eles: cy.elements(), padding: 70 },
          duration: 180,
        });
      }
    }

    elements.forEach((element) => {
      const current = cy.getElementById(element.data.id);
      if (current.length) {
        current.data(element.data);
        current.classes(element.classes || "");
      }
    });
    cy.nodes().unselect();
    if (selectedTerm) {
      cy.getElementById(selectedTerm).select();
    }
  }, [elements, graphSession, ready, selectedTerm]);

  return (
    <section className="stage">
      <div ref={containerRef} className="graph" aria-label="Synonym graph" />
      {empty && (
        <div className="stage-empty">
          <strong>Pick a starting word</strong>
          <span>Search, choose a favorite, or take a random turn.</span>
        </div>
      )}
    </section>
  );
});

export default GraphStage;
