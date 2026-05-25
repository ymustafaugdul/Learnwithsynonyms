const DATA_ROOT = `${import.meta.env.BASE_URL}data`;
const shardCache = new Map();

async function fetchGzippedJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Unable to load ${url} (${response.status})`);
  }

  const encoded = await response.arrayBuffer();
  const bytes = new Uint8Array(encoded);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  if (!("DecompressionStream" in window)) {
    throw new Error("This browser cannot open compressed graph assets. Use a modern browser.");
  }

  const stream = new Blob([encoded]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

export function loadIndex() {
  return fetchGzippedJson(`${DATA_ROOT}/index.json.gz`);
}

export async function loadNeighborhood(term, index) {
  const shardId = index.terms[term]?.s;
  if (!shardId) {
    return null;
  }
  if (!shardCache.has(shardId)) {
    shardCache.set(
      shardId,
      fetchGzippedJson(`${DATA_ROOT}/neighborhoods/${shardId}.json.gz`),
    );
  }
  const shard = await shardCache.get(shardId);
  return shard[term] || null;
}

export const POS_OPTIONS = [
  { id: "noun", label: "Noun", color: "#56c6ff" },
  { id: "verb", label: "Verb", color: "#38d9a9" },
  { id: "adjective", label: "Adjective", color: "#c4a1ff" },
  { id: "adverb", label: "Adverb", color: "#ffc857" },
];

export function primaryPos(positions = []) {
  return POS_OPTIONS.find(({ id }) => positions.includes(id))?.id || positions[0] || "unknown";
}
