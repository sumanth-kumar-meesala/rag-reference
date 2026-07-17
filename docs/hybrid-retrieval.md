# Hybrid Retrieval

## Why hybrid

Pure vector search captures meaning but misses exact terms — identifiers, error codes, rare
keywords. Pure keyword search (BM25 or Postgres full-text) nails exact terms but misses
paraphrase and synonyms. Hybrid retrieval runs both arms and fuses the results, so exact-match
and semantic-match questions both work.

## Reciprocal Rank Fusion

Reciprocal Rank Fusion (RRF) combines ranked lists using only each document's rank position,
not its raw score. Because it ignores raw scores, the vector and keyword arms do not need any
score calibration between them. Each document's fused score is the sum of `1 / (k + rank)`
across the lists it appears in, with `k = 60` by convention.

| arm | strength | weakness |
|---|---|---|
| vector | paraphrase, meaning | exact and rare terms |
| keyword | exact and rare terms | synonyms, meaning |
