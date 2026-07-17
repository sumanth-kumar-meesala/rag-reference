import { pool, toVector, config } from '../config.js';
import { resolveEmbeddings } from '../providers.js';
import type { RetrievedChunk } from '../core/types.js';

const CANDIDATES = 30; // per-arm candidates before fusion
const RRF_K = 60; // standard Reciprocal Rank Fusion constant

interface Row {
  id: number;
  source: string;
  heading: string;
  content: string;
}

/**
 * Hybrid retrieval, entirely in Postgres:
 *   - semantic: pgvector cosine KNN (embedding <=> query)
 *   - keyword:  full-text (tsvector @@ websearch_to_tsquery)
 * fused with Reciprocal Rank Fusion. Pure vector search misses exact terms (IDs, error
 * codes, rare words); pure keyword misses paraphrase. RRF needs no score calibration
 * between the two arms — it only uses ranks.
 */
export async function hybridRetrieve(query: string, k = config.topK): Promise<RetrievedChunk[]> {
  const embeddings = await resolveEmbeddings();
  const qvec = toVector(await embeddings.embedQuery(query));

  const [vec, fts] = await Promise.all([
    pool.query<Row>(
      `SELECT id, source, heading, content
         FROM documents
        ORDER BY embedding <=> $1
        LIMIT $2`,
      [qvec, CANDIDATES],
    ),
    pool.query<Row>(
      `SELECT id, source, heading, content
         FROM documents
        WHERE tsv @@ websearch_to_tsquery('english', $1)
        ORDER BY ts_rank(tsv, websearch_to_tsquery('english', $1)) DESC
        LIMIT $2`,
      [query, CANDIDATES],
    ),
  ]);

  const fused = new Map<number, { row: Row; score: number }>();
  const fuse = (rows: Row[]) => {
    rows.forEach((row, rank) => {
      const entry = fused.get(row.id) ?? { row, score: 0 };
      entry.score += 1 / (RRF_K + rank + 1);
      fused.set(row.id, entry);
    });
  };
  fuse(vec.rows);
  fuse(fts.rows);

  return [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ row, score }) => ({ ...row, score }));
}
