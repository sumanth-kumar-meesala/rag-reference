// Public entry point — import this to embed the agent in any TS/JS app:
//   import { ask, askStream } from 'rag-reference';
export { ask, askStream, buildGraph } from './agent.js';
export { hybridRetrieve } from '../retrieve/hybrid.js';
export type { RetrievedChunk, AgentResult, StreamEvent } from './types.js';
export type { ModelChoice } from '../providers.js';
