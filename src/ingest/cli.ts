import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { pool, config } from '../config.js';
import { resolveEmbeddings } from '../providers.js';
import { chunkMarkdown } from './chunk.js';
import { storeChunks } from './store.js';

const EXTS = new Set(['.md', '.mdx', '.markdown', '.txt']);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

async function main() {
  const roots = process.argv.slice(2);
  if (roots.length === 0) {
    console.error('usage: npm run ingest <file-or-dir> [more...]');
    process.exit(1);
  }

  const files = roots
    .flatMap((r) => (statSync(r).isDirectory() ? walk(r) : [r]))
    .filter((f) => EXTS.has(extname(f).toLowerCase()));

  if (files.length === 0) {
    console.error('no .md / .mdx / .markdown / .txt files found in the given path(s)');
    process.exit(1);
  }

  const embeddings = await resolveEmbeddings();
  let total = 0;

  for (const file of files) {
    const chunks = chunkMarkdown(file, readFileSync(file, 'utf8'));
    if (chunks.length === 0) continue;

    const vectors = await embeddings.embedDocuments(chunks.map((c) => c.content));
    if (vectors[0]!.length !== config.embeddingDim) {
      throw new Error(
        `Embedding dim ${vectors[0]!.length} != EMBEDDING_DIM ${config.embeddingDim}. ` +
          'Update EMBEDDING_DIM and the VECTOR(...) column in schema.sql to match your model.',
      );
    }

    await storeChunks(file, chunks, vectors);
    total += chunks.length;
    console.log(`  ${file} → ${chunks.length} chunks`);
  }

  console.log(`\ningested ${files.length} file(s), ${total} chunks.`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
