import { pool, toVector } from '../config.js';
import type { Chunk } from './chunk.js';

/** Replace a file's chunks with a fresh set (idempotent re-ingest) inside one transaction. */
export async function storeChunks(source: string, chunks: Chunk[], vectors: number[][]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM documents WHERE source = $1', [source]);
    // ponytail: per-row insert — plenty for reference-scale corpora. Batch with UNNEST if
    // you're ingesting hundreds of thousands of chunks.
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]!;
      await client.query(
        'INSERT INTO documents (source, heading, content, token_count, embedding) VALUES ($1, $2, $3, $4, $5)',
        [source, c.heading, c.content, c.tokenCount, toVector(vectors[i]!)],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
