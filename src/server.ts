import { readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { stream } from 'hono/streaming';
import { config } from './config.js';
import { askStream } from './core/agent.js';

// UI is a single self-contained file; read it once at startup (path is cwd-independent).
const INDEX = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

const app = new Hono();

app.get('/', (c) => c.html(INDEX));
app.get('/health', (c) => c.json({ ok: true }));

app.get('/api/config', (c) =>
  c.json({
    chat: { provider: config.chatProvider, model: config.chatModel },
    embed: { provider: config.embedProvider, model: config.embedModel },
    chatProviders: ['openai', 'anthropic', 'google', 'ollama'],
  }),
);

// NDJSON stream: one JSON object per line — {type:'step',node} … then {type:'answer',answer,sources}.
app.post('/api/chat', (c) =>
  stream(c, async (s) => {
    const body = (await c.req.json()) as { question?: string; provider?: string; model?: string };
    if (!body.question) {
      await s.write(JSON.stringify({ type: 'error', error: 'question required' }) + '\n');
      return;
    }
    try {
      for await (const ev of askStream(body.question, { provider: body.provider, model: body.model })) {
        await s.write(JSON.stringify(ev) + '\n');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await s.write(JSON.stringify({ type: 'error', error: message }) + '\n');
    }
  }),
);

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`RAG UI + API → http://localhost:${info.port}`);
});
