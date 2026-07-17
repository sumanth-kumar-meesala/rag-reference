# Agentic RAG

## What makes RAG agentic

Naive RAG retrieves once and generates once. Agentic RAG adds control flow: it grades the
retrieved documents for relevance and, when they are weak, rewrites the query and retrieves
again before generating. This corrective loop is what makes it "agentic" rather than a single
straight-line chain.

## The corrective loop

The agent runs `retrieve → grade → (rewrite → retrieve)* → generate`. A relevance grader drops
off-topic chunks. If too few survive, a query-rewriting step reformulates the question and the
agent retrieves again, up to a small rewrite budget. The generator then answers using only the
surviving sources.

## Citations and refusal

Every answer cites the sources it used with inline markers like `[1]`. If no relevant source is
found after the rewrite budget is exhausted, the agent says it could not find the information
instead of guessing from outside knowledge.
