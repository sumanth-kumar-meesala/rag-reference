export interface RetrievedChunk {
  id: number;
  source: string;
  heading: string;
  content: string;
  score: number; // fused RRF score
}

export interface AgentResult {
  answer: string;
  sources: RetrievedChunk[];
  steps: string[]; // ordered node names the agent ran (retrieve, grade, rewrite, generate)
}

export type StreamEvent =
  | { type: 'step'; node: string }
  | { type: 'answer'; answer: string; sources: RetrievedChunk[] };
