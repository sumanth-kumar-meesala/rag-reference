# pgvector

## Storage

pgvector stores embeddings in a `VECTOR` column inside Postgres. Cosine distance uses the `<=>`
operator. This project keeps both the embedding and a generated `tsvector` column on the same
row, so semantic search and keyword search share a single source of truth for the text.

## Indexing

An HNSW index accelerates approximate nearest-neighbor search over the vector column, and a GIN
index accelerates full-text search over the tsvector column. Re-ingesting a file deletes and
re-inserts that file's rows, so the indexes stay consistent with the source documents.
