<div align="center">

# 🔎 RAG Reference — Agentic

**A clean, documented reference implementation of *agentic* Retrieval-Augmented Generation on LangGraph — hybrid retrieval, self-correction, citations, a UI, and evals. Import it, or run it as an API.**

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?style=flat-square&logo=langchain&logoColor=white)
![pgvector](https://img.shields.io/badge/pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Providers](https://img.shields.io/badge/OpenAI·Anthropic·Google·Ollama-412991?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-8b5cf6?style=flat-square)

</div>

---

## Why this exists

Most RAG demos stop at "embed and retrieve top-k," which is exactly what produces confident, wrong answers. This repo shows the parts that decide quality in production, wired as a small **agentic** graph that self-corrects instead of blindly generating:

- **Agentic loop (LangGraph)** — retrieve → **grade relevance** → **rewrite & re-retrieve** if weak → generate. A bad first retrieval fixes itself instead of poisoning the answer.
- **Hybrid retrieval** — keyword *and* semantic, fused with Reciprocal Rank Fusion, all inside Postgres. Pure vector search misses exact terms; pure keyword misses paraphrase.
- **Citations by default** — every answer is grounded in and traceable to its sources; no sources → it says so instead of guessing.
- **Multi-provider** — OpenAI, Anthropic, Google, or Ollama for chat; swappable per request. Independent embedding provider.
- **A tiny eval harness** — retrieval hit@k + answer checks + optional LLM-as-judge, so quality is *measured*, not vibes.

### Why LangGraph over plain LangChain?

Agentic RAG is a **stateful loop**, not a linear chain. LangChain chains run start-to-finish once; LangGraph models the cyclic "retrieve → grade → *maybe go back* → generate" control flow directly, with typed state. It's built *on* LangChain, so you still get all its model/embedding integrations.

## Architecture

```
Ingest:  load → structure-aware chunk → embed → store (pgvector + tsvector)

Query:   ┌─────────┐   ┌───────┐   enough?   ┌──────────┐
         │ retrieve│──▶│ grade │──────┬─────▶│ generate │──▶ answer + citations
         └─────────┘   └───────┘      │      └──────────┘
              ▲                        │ too few relevant
              └──────── rewrite ◀──────┘   (up to MAX_REWRITES)
```

## Three ways to integrate it anywhere

**1. Import the agent** (any TS/JS app):

```ts
import { ask } from 'rag-reference';
const { answer, sources, steps } = await ask('How does hybrid retrieval work?');
// answer: "... fused with RRF [1][2]", sources: [{source, heading, content}], steps: [retrieve, grade, generate]
```

**2. Call the HTTP API** (any language) — `npm run serve`:

```bash
curl -N -X POST localhost:3000/api/chat \
  -H 'content-type: application/json' \
  -d '{"question":"How does hybrid retrieval work?","provider":"anthropic","model":"claude-sonnet-4-5"}'
# → NDJSON stream: {"type":"step","node":"retrieve"} … {"type":"answer","answer":"…","sources":[…]}
```

**3. Embed the UI** — the same `npm run serve` hosts a minimal daisyUI chat at `localhost:3000` (iframe it anywhere).

## Quick start

```bash
git clone https://github.com/sumanth-kumar-meesala/rag-reference
cd rag-reference
cp .env.example .env      # set DATABASE_URL + one provider API key
npm install

npm run db:setup          # create the pgvector table + indexes (needs Postgres w/ the vector extension)
npm run ingest ./docs     # structure-aware chunk + embed + store a folder
npm run ask "What is Reciprocal Rank Fusion?"   # one-shot CLI
npm run serve             # UI + API on http://localhost:3000
npm run eval              # score the eval set (add --judge for LLM-as-judge)
```

Prerequisite: a Postgres with the [`pgvector`](https://github.com/pgvector/pgvector) extension available (`docker run -e POSTGRES_PASSWORD=postgres -p 5432:5432 pgvector/pgvector:pg16`).

## Configuration

Everything is env-driven (see [`.env.example`](.env.example)). The **chat** model is chosen per request; the **embedding** model is fixed at ingest time.

| Provider | Chat | Embeddings | Notes |
|---|---|---|---|
| `openai` | ✅ | ✅ | default |
| `anthropic` | ✅ | — | no embeddings API |
| `google` | ✅ | ✅ | |
| `ollama` | ✅ | ✅ | local, set `OLLAMA_BASE_URL` |

> ⚠️ The embedding model's output dimensions must match `EMBEDDING_DIM` **and** the `VECTOR(...)` column in [`schema.sql`](schema.sql). Ingest fails loudly if they don't. Don't change the embedding model after ingesting without re-ingesting.

## What's inside

| Module | Responsibility |
|---|---|
| [`src/core/agent.ts`](src/core/agent.ts) | The LangGraph state machine: retrieve → grade → rewrite → generate |
| [`src/retrieve/hybrid.ts`](src/retrieve/hybrid.ts) | Hybrid pgvector + full-text retrieval, fused with RRF |
| [`src/providers.ts`](src/providers.ts) | Multi-provider chat + embedding resolution (dynamic import) |
| [`src/ingest/`](src/ingest/) | Structure-aware chunking → embedding → storage + CLI |
| [`src/server.ts`](src/server.ts) | Hono HTTP API (streaming) + serves the UI |
| [`public/index.html`](public/index.html) | Minimal daisyUI/Tailwind chat, streams the agent's steps live |
| [`src/evals/`](src/evals/) | Fixed question set + scoring (hit@k / must-include / LLM-judge) |

## Design decisions

- **Structure-aware chunking over fixed-size** — splits on markdown headings (carrying the full heading path as context) and never breaks tables or code fences; only an oversized single block is split by whitespace, and adjacent chunks share a small overlap. Fixed-size blocks slice tables and sentences in half, which retrieves worse. Token counting is a `chars/4` heuristic — swap for `tiktoken` if you need exact budgeting.
- **Hybrid retrieval, one datastore** — the embedding and a generated `tsvector` live on the same Postgres row, so semantic and keyword search share a single source of truth. No second search engine to keep in sync.
- **RRF for fusion** — Reciprocal Rank Fusion combines the two ranked lists using *rank only*, so the vector and keyword arms need no score calibration between them. It's the fusion step *and* the re-rank, with zero extra dependencies or reranker API.
- **Citations enforced structurally** — the generator returns `{answer, citations[]}` via structured output; only cited, in-range sources are returned as provenance. If grading leaves no relevant docs, the agent refuses rather than inventing an answer.
- **Chat provider swappable per request; embeddings fixed** — generation is a runtime choice (the UI exposes it); the embedding model is an ingest-time/infra decision, because changing it would invalidate every stored vector.

## Evals

`npm run eval` runs a fixed [question set](evals/questions.json) through the full agent and scores:

- **retrieval hit@k** — did the expected source surface in the retrieved set?
- **answer must-include** — deterministic substring checks (exact-match style).
- **LLM-as-judge** *(opt-in `--judge`)* — a model rates faithfulness 1–5, penalizing unsupported claims.

Results aren't pre-filled here because they depend on your corpus, provider, and model — run it against your own docs and record the numbers. One defensible number beats five vague claims.

## Extending

- **New provider** — add a case to `resolveChatModel` / `resolveEmbeddings` in [`src/providers.ts`](src/providers.ts).
- **New source type** (PDF, HTML) — add a loader in front of `chunkMarkdown` in [`src/ingest/cli.ts`](src/ingest/cli.ts).
- **Tune the agent** — `TOP_K`, `MAX_REWRITES` in `.env`; grading/answer prompts in [`src/core/agent.ts`](src/core/agent.ts).

`npm run check` runs the chunker's self-check; `npm run typecheck` type-checks the whole thing.

---

## License

MIT

<sub>Built by <a href="https://sumanth-kumar-meesala.github.io">Sumanth Kumar Meesala</a> · Senior AI Engineer, Melbourne</sub>
