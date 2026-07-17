-- Everything lives in Postgres: pgvector for semantic search, tsvector for keyword search.
-- One table, two indexes, fused at query time with Reciprocal Rank Fusion. No separate search engine.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS documents (
  id          BIGSERIAL PRIMARY KEY,
  source      TEXT   NOT NULL,          -- file path the chunk came from
  heading     TEXT   NOT NULL DEFAULT '', -- heading path, e.g. "Guide › Retrieval › Hybrid"
  content     TEXT   NOT NULL,
  token_count INT    NOT NULL DEFAULT 0,
  embedding   VECTOR(1536),             -- must match EMBEDDING_MODEL dimensions
  -- keyword search index is derived, not stored by the app: one source of truth for the text
  tsv         tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Semantic: HNSW over cosine distance (the <=> operator).
CREATE INDEX IF NOT EXISTS documents_embedding_idx
  ON documents USING hnsw (embedding vector_cosine_ops);

-- Keyword: GIN over the generated tsvector.
CREATE INDEX IF NOT EXISTS documents_tsv_idx
  ON documents USING gin (tsv);

-- Re-ingesting a file replaces its chunks; this index makes that delete cheap.
CREATE INDEX IF NOT EXISTS documents_source_idx
  ON documents (source);
