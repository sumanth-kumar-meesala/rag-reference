import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pool } from '../config.js';

// Applies schema.sql (idempotent — safe to run repeatedly).
const schemaPath = fileURLToPath(new URL('../../schema.sql', import.meta.url));

async function main() {
  const sql = readFileSync(schemaPath, 'utf8');
  await pool.query(sql);
  console.log('Schema applied. Table "documents" and its indexes are ready.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
