"""Build compressed, lazy-loadable Lexical Labyrinth graph assets.

The development source may be a WordNet-style CSV. For migration from the
prototype, the embedded JSON in lexical_labyrinth.html can also be used.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import json
import re
from pathlib import Path


SPLIT_RE = re.compile(r"[;|]+")
SHARD_COUNT = 64


def clean_term(value: str) -> str:
    return " ".join(str(value).strip().split())


def normalize_pos(pos: str) -> str:
    value = clean_term(pos).lower()
    return "adjective" if value == "satellite" else value


def build_graph_from_csv(csv_path: Path) -> tuple[dict, dict]:
    raw_index: dict[str, dict[str, set[str]]] = {}
    direct_edges: set[tuple[str, str]] = set()
    source_rows = 0

    with csv_path.open("r", encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source):
            source_rows += 1
            lemma = clean_term(row.get("lemma", ""))
            if not lemma:
                continue

            pos_clean = clean_term(row.get("part_of_speech", ""))
            pos_norm = normalize_pos(pos_clean)
            entry = raw_index.setdefault(
                lemma,
                {"pos": set(), "original_pos": set(), "direct": set(), "neighbors": set()},
            )
            if pos_norm:
                entry["pos"].add(pos_norm)
            if pos_clean:
                entry["original_pos"].add(pos_clean)

            for synonym in SPLIT_RE.split(row.get("synonyms", "")):
                synonym = clean_term(synonym)
                if not synonym or synonym.lower() == lemma.lower():
                    continue
                entry["direct"].add(synonym)
                entry["neighbors"].add(synonym)
                direct_edges.add((lemma, synonym))
                neighbor = raw_index.setdefault(
                    synonym,
                    {"pos": set(), "original_pos": set(), "direct": set(), "neighbors": set()},
                )
                neighbor["neighbors"].add(lemma)

    graph = finalize_graph(raw_index)
    return graph, make_stats(graph, len(direct_edges), source_rows)


def finalize_graph(raw_index: dict[str, dict[str, set[str]]]) -> dict:
    graph = {}
    for term, entry in raw_index.items():
        graph[term] = {
            "pos": sorted(entry["pos"]),
            "original_pos": sorted(entry["original_pos"]),
            "direct": sorted(entry["direct"], key=lambda item: (len(item), item.lower())),
            "neighbors": sorted(entry["neighbors"], key=lambda item: (len(item), item.lower())),
            "degree": len(entry["neighbors"]),
        }
    return graph


def graph_from_html(html_path: Path) -> tuple[dict, dict]:
    html = html_path.read_text(encoding="utf-8")
    marker = '<script id="graph-data" type="application/json">'
    start = html.find(marker)
    if start < 0:
        raise ValueError(f"No embedded graph-data script found in {html_path}")
    start += len(marker)
    end = html.find("</script>", start)
    graph = json.loads(html[start:end])
    direct_edges = sum(len(record.get("direct", [])) for record in graph.values())
    return graph, make_stats(graph, direct_edges, None)


def make_stats(graph: dict, direct_edges: int, source_rows: int | None) -> dict:
    stats = {
        "nodes": len(graph),
        "direct_edges": direct_edges,
        "undirected_links_for_navigation": sum(record["degree"] for record in graph.values()) // 2,
    }
    if source_rows is not None:
        stats["source_rows"] = source_rows
    return stats


def shard_id(term: str) -> str:
    bucket = int(hashlib.sha1(term.encode("utf-8")).hexdigest()[:8], 16) % SHARD_COUNT
    return f"{bucket:02x}"


def write_gzip_json(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with path.open("wb") as target:
        with gzip.GzipFile(filename="", mode="wb", fileobj=target, mtime=0) as compressed:
            compressed.write(encoded)


def write_assets(graph: dict, stats: dict, output_dir: Path) -> None:
    shards: dict[str, dict] = {f"{index:02x}": {} for index in range(SHARD_COUNT)}
    compact_index = {}
    for term, record in graph.items():
        shard = shard_id(term)
        shards[shard][term] = record
        compact_index[term] = {
            "p": record.get("pos", []),
            "d": record.get("degree", 0),
            "s": shard,
        }

    write_gzip_json(output_dir / "index.json.gz", {"stats": stats, "terms": compact_index})
    for shard, records in shards.items():
        write_gzip_json(output_dir / "neighborhoods" / f"{shard}.json.gz", records)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--csv", type=Path, help="CSV source with lemma/part_of_speech/synonyms columns")
    source.add_argument("--from-html", type=Path, help="Standalone prototype containing graph-data JSON")
    parser.add_argument("--out-dir", type=Path, default=Path("public/data"))
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    if args.csv:
        graph_data, graph_stats = build_graph_from_csv(args.csv)
    else:
        graph_data, graph_stats = graph_from_html(args.from_html)
    write_assets(graph_data, graph_stats, args.out_dir)
    print(graph_stats)
    print(f"Wrote compressed index and {SHARD_COUNT} neighborhood shards to {args.out_dir}")
