import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import { pool } from '../config.js';
import { ask } from '../core/agent.js';
import { resolveChatModel } from '../providers.js';

// Two scoring modes:
//   - deterministic: retrieval hit@k (did the expected source surface?) + answer must-include substrings
//   - LLM-as-judge (opt-in with `--judge`): a model scores faithfulness 1–5
interface EvalCase {
  question: string;
  expectSource?: string; // substring the retrieved source path should contain
  mustInclude?: string[]; // substrings the answer must contain (case-insensitive)
}

const JudgeSchema = z.object({
  score: z.number().min(1).max(5).describe('1 = unsupported/irrelevant, 5 = fully grounded and complete'),
  reason: z.string(),
});

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : 'n/a');

async function main() {
  const useJudge = process.argv.includes('--judge');
  const cases: EvalCase[] = JSON.parse(
    readFileSync(new URL('../../evals/questions.json', import.meta.url), 'utf8'),
  );
  const judge = useJudge ? (await resolveChatModel()).withStructuredOutput(JudgeSchema, { name: 'judge' }) : null;

  let rHit = 0, rTotal = 0, iPass = 0, iTotal = 0, jSum = 0, jCount = 0;

  for (const c of cases) {
    const { answer, sources } = await ask(c.question);
    let line = `\nQ: ${c.question}`;

    if (c.expectSource !== undefined) {
      rTotal++;
      const hit = sources.some((s) => s.source.includes(c.expectSource!));
      if (hit) rHit++;
      line += `\n  retrieval: ${hit ? 'HIT ' : 'MISS'}  (want "${c.expectSource}")`;
    }
    if (c.mustInclude?.length) {
      iTotal++;
      const ok = c.mustInclude.every((m) => answer.toLowerCase().includes(m.toLowerCase()));
      if (ok) iPass++;
      line += `\n  include:   ${ok ? 'PASS' : 'FAIL'}  (${c.mustInclude.join(', ')})`;
    }
    if (judge) {
      const context = sources.map((s, i) => `[${i + 1}] ${s.content}`).join('\n\n');
      const g = await judge.invoke([
        new SystemMessage(
          'Rate 1–5 how well the answer is supported by the sources and answers the question. Penalize any claim not present in the sources.',
        ),
        new HumanMessage(`Question: ${c.question}\n\nAnswer: ${answer}\n\nSources:\n${context}`),
      ]);
      jSum += g.score;
      jCount++;
      line += `\n  judge:     ${g.score}/5 — ${g.reason}`;
    }

    line += `\n  answer:    ${answer.slice(0, 160)}${answer.length > 160 ? '…' : ''}`;
    console.log(line);
  }

  console.log('\n=== summary ===');
  console.log(`retrieval hit@k:     ${rHit}/${rTotal} (${pct(rHit, rTotal)})`);
  console.log(`answer must-include: ${iPass}/${iTotal} (${pct(iPass, iTotal)})`);
  if (jCount) console.log(`LLM-judge avg:       ${(jSum / jCount).toFixed(2)}/5`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
