import { pool } from '../config.js';
import { ask } from '../core/agent.js';

async function main() {
  const question = process.argv.slice(2).join(' ').trim();
  if (!question) {
    console.error('usage: npm run ask "your question"');
    process.exit(1);
  }

  const { answer, sources, steps } = await ask(question);

  console.log(`\n${answer}\n`);
  if (sources.length) {
    console.log('Sources:');
    sources.forEach((s, i) => console.log(`  [${i + 1}] ${s.heading || s.source}  —  ${s.source}`));
  }
  console.log(`\nagent path: ${steps.join(' → ')}`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
