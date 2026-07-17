import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { Embeddings } from '@langchain/core/embeddings';
import { config } from './config.js';

// Provider packages are imported dynamically so you only need the ones you actually use installed.
// API keys are read from the environment by each LangChain integration (OPENAI_API_KEY, etc.).

export interface ModelChoice {
  provider?: string;
  model?: string;
}

export async function resolveChatModel(choice: ModelChoice = {}): Promise<BaseChatModel> {
  const provider = (choice.provider ?? config.chatProvider).toLowerCase();
  const model = choice.model ?? config.chatModel;
  switch (provider) {
    case 'openai': {
      const { ChatOpenAI } = await import('@langchain/openai');
      return new ChatOpenAI({ model, temperature: 0 });
    }
    case 'anthropic': {
      const { ChatAnthropic } = await import('@langchain/anthropic');
      return new ChatAnthropic({ model, temperature: 0 });
    }
    case 'google': {
      const { ChatGoogleGenerativeAI } = await import('@langchain/google-genai');
      return new ChatGoogleGenerativeAI({ model, temperature: 0 });
    }
    case 'ollama': {
      const { ChatOllama } = await import('@langchain/ollama');
      return new ChatOllama({ model, temperature: 0, baseUrl: process.env.OLLAMA_BASE_URL });
    }
    default:
      throw new Error(`Unknown LLM_PROVIDER: ${provider} (expected openai | anthropic | google | ollama)`);
  }
}

// Embeddings are resolved once and cached — the same model must serve ingest and query time.
let embedCache: Promise<Embeddings> | undefined;
export function resolveEmbeddings(): Promise<Embeddings> {
  return (embedCache ??= createEmbeddings());
}

async function createEmbeddings(): Promise<Embeddings> {
  const provider = config.embedProvider.toLowerCase();
  const model = config.embedModel;
  switch (provider) {
    case 'openai': {
      const { OpenAIEmbeddings } = await import('@langchain/openai');
      return new OpenAIEmbeddings({ model });
    }
    case 'google': {
      const { GoogleGenerativeAIEmbeddings } = await import('@langchain/google-genai');
      return new GoogleGenerativeAIEmbeddings({ model });
    }
    case 'ollama': {
      const { OllamaEmbeddings } = await import('@langchain/ollama');
      return new OllamaEmbeddings({ model, baseUrl: process.env.OLLAMA_BASE_URL });
    }
    default:
      throw new Error(`Unknown EMBEDDING_PROVIDER: ${provider} (expected openai | google | ollama; anthropic has no embeddings API)`);
  }
}
