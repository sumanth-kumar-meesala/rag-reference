import { StateGraph, Annotation, START, END } from '@langchain/langgraph';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { z } from 'zod';
import { config } from '../config.js';
import { hybridRetrieve } from '../retrieve/hybrid.js';
import { resolveChatModel, type ModelChoice } from '../providers.js';
import type { RetrievedChunk, AgentResult, StreamEvent } from './types.js';

// Corrective/agentic RAG as a state machine:
//
//   START → retrieve → grade ─┬─(enough relevant docs)→ generate → END
//                             └─(too few, budget left)→ rewrite → retrieve …
//
// The grade→rewrite→retrieve loop is what makes it "agentic": a bad first retrieval
// self-corrects instead of feeding garbage to the generator.

const AgentState = Annotation.Root({
  question: Annotation<string>,
  query: Annotation<string>, // current search query (starts = question, may be rewritten)
  documents: Annotation<RetrievedChunk[]>({ reducer: (_, b) => b, default: () => [] }),
  answer: Annotation<string>({ reducer: (_, b) => b, default: () => '' }),
  rewrites: Annotation<number>({ reducer: (_, b) => b, default: () => 0 }),
  steps: Annotation<string[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
});
type State = typeof AgentState.State;

const GradeSchema = z.object({
  relevant: z.array(z.number()).describe('0-based indices of documents that help answer the question'),
});

const AnswerSchema = z.object({
  answer: z.string().describe('Answer grounded ONLY in the sources, citing them inline as [1], [2], …'),
  citations: z.array(z.number()).describe('1-based source numbers actually used in the answer'),
});

export function buildGraph(chat: BaseChatModel) {
  const retrieve = async (state: State) => {
    const query = state.query || state.question;
    const documents = await hybridRetrieve(query, config.topK);
    return { documents, query, steps: ['retrieve'] };
  };

  // ponytail: grade all docs in one LLM call (indices), not one call per doc. Cheaper;
  // upgrade to per-doc grading if you need finer relevance on large candidate sets.
  const grade = async (state: State) => {
    if (state.documents.length === 0) return { steps: ['grade'] };
    const list = state.documents
      .map((d, i) => `[${i}] (${d.heading || d.source})\n${d.content}`)
      .join('\n\n');
    const grader = chat.withStructuredOutput<{ relevant: number[] }>(GradeSchema, { name: 'grade' });
    const res = await grader.invoke([
      new SystemMessage(
        'You filter retrieved documents. Return the indices of ONLY the documents containing information useful for answering the question. If none are useful, return an empty array.',
      ),
      new HumanMessage(`Question: ${state.question}\n\nDocuments:\n${list}`),
    ]);
    const keep = new Set(res.relevant);
    const documents = state.documents.filter((_, i) => keep.has(i));
    return { documents, steps: ['grade'] };
  };

  const rewrite = async (state: State) => {
    const res = await chat.invoke([
      new SystemMessage(
        'Rewrite the user question into a better search query for a hybrid keyword+semantic search. Return ONLY the rewritten query, no preamble.',
      ),
      new HumanMessage(state.question),
    ]);
    return { query: String(res.content).trim(), rewrites: state.rewrites + 1, steps: ['rewrite'] };
  };

  const generate = async (state: State) => {
    if (state.documents.length === 0) {
      return {
        answer: "I couldn't find relevant information in the indexed documents to answer that.",
        documents: [],
        steps: ['generate'],
      };
    }
    const sources = state.documents
      .map((d, i) => `[${i + 1}] ${d.heading || d.source}\n${d.content}`)
      .join('\n\n');
    const writer = chat.withStructuredOutput<{ answer: string; citations: number[] }>(AnswerSchema, {
      name: 'answer',
    });
    const res = await writer.invoke([
      new SystemMessage(
        'Answer the question using ONLY the numbered sources. Cite each claim inline with [n] matching the source numbers. If the sources do not contain the answer, say so plainly. Never use outside knowledge.',
      ),
      new HumanMessage(`Question: ${state.question}\n\nSources:\n${sources}`),
    ]);
    // Return provenance = the sources actually cited (dedup, in order); fall back to all.
    const valid = [...new Set(res.citations)].filter((n) => n >= 1 && n <= state.documents.length);
    const nums = valid.length ? valid : state.documents.map((_, i) => i + 1);
    const used = nums.map((n) => state.documents[n - 1]!);
    return { answer: res.answer, documents: used, steps: ['generate'] };
  };

  const decide = (state: State): 'rewrite' | 'generate' =>
    state.documents.length === 0 && state.rewrites < config.maxRewrites ? 'rewrite' : 'generate';

  return new StateGraph(AgentState)
    .addNode('retrieve', retrieve)
    .addNode('grade', grade)
    .addNode('rewrite', rewrite)
    .addNode('generate', generate)
    .addEdge(START, 'retrieve')
    .addEdge('retrieve', 'grade')
    .addConditionalEdges('grade', decide, { rewrite: 'rewrite', generate: 'generate' })
    .addEdge('rewrite', 'retrieve')
    .addEdge('generate', END)
    .compile();
}

/** One-shot: run the agent to completion. */
export async function ask(question: string, choice: ModelChoice = {}): Promise<AgentResult> {
  const graph = buildGraph(await resolveChatModel(choice));
  const final = await graph.invoke({ question });
  return { answer: final.answer, sources: final.documents, steps: final.steps };
}

/** Streaming: yields a `step` event per node as the agent runs, then a final `answer`. */
export async function* askStream(question: string, choice: ModelChoice = {}): AsyncGenerator<StreamEvent> {
  const graph = buildGraph(await resolveChatModel(choice));
  let documents: RetrievedChunk[] = [];
  let answer = '';
  const stream = await graph.stream({ question }, { streamMode: 'updates' });
  for await (const chunk of stream) {
    for (const [node, update] of Object.entries(chunk)) {
      yield { type: 'step', node };
      const u = update as Partial<{ documents: RetrievedChunk[]; answer: string }>;
      if (u?.documents) documents = u.documents;
      if (typeof u?.answer === 'string') answer = u.answer;
    }
  }
  yield { type: 'answer', answer, sources: documents };
}
