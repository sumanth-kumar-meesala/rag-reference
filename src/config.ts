import 'dotenv/config';
import { Pool } from 'pg';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}

export const config = {
  // Chat model — the agent's reasoning; can be overridden per request.
  chatProvider: process.env.LLM_PROVIDER ?? 'openai',
  chatModel: process.env.LLM_MODEL ?? 'gpt-4o-mini',

  // Embedding model — fixed at ingest time; must match the pgvector column dimensions.
  embedProvider: process.env.EMBEDDING_PROVIDER ?? 'openai',
  embedModel: process.env.EMBEDDING_MODEL ?? 'text-embedding-3-small',
  embeddingDim: Number(process.env.EMBEDDING_DIM ?? 1536),

  topK: Number(process.env.TOP_K ?? 6),
  maxRewrites: Number(process.env.MAX_REWRITES ?? 2),
  port: Number(process.env.PORT ?? 3000),
};

// Postgres is needed by every command; fail fast if the URL is missing.
export const pool = new Pool({ connectionString: required('DATABASE_URL') });

/** Format a number[] the way pgvector expects it as a bound parameter: '[1,2,3]'. */
export function toVector(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}
