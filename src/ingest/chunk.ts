import assert from 'node:assert';
import { pathToFileURL } from 'node:url';

export interface Chunk {
  source: string;
  heading: string; // heading path, e.g. "Guide › Retrieval › Hybrid"
  content: string;
  tokenCount: number;
}

const MAX_TOKENS = 400;
const OVERLAP_TOKENS = 50;
const CHARS_PER_TOKEN = 4; // ponytail: rough heuristic; swap for tiktoken if you need exact budgeting

const estimateTokens = (s: string): number => Math.ceil(s.length / CHARS_PER_TOKEN);

/**
 * Structure-aware markdown chunking: split on headings (carrying the full heading path),
 * then pack content into ~MAX_TOKENS chunks WITHOUT breaking tables, code fences, or
 * paragraphs. Only an oversized single block is split by whitespace as a last resort.
 * Adjacent chunks share a small overlap so answers spanning a boundary still retrieve.
 */
export function chunkMarkdown(source: string, text: string): Chunk[] {
  const sections: { heading: string; body: string[] }[] = [];
  const stack: string[] = [];
  let cur = { heading: '', body: [] as string[] };
  sections.push(cur);

  for (const line of text.split('\n')) {
    const m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) {
      const level = m[1]!.length;
      stack.length = level - 1;
      stack[level - 1] = m[2]!.trim();
      cur = { heading: stack.filter(Boolean).join(' › '), body: [] };
      sections.push(cur);
    } else {
      cur.body.push(line);
    }
  }

  const chunks: Chunk[] = [];
  for (const section of sections) {
    const atoms = splitAtoms(section.body).flatMap((a) =>
      estimateTokens(a) > MAX_TOKENS ? splitOversized(a) : [a],
    );

    let buf: string[] = [];
    let overlapCount = 0; // leading atoms carried over from the previous chunk
    let bufTokens = 0;
    const flush = () => {
      const content = buf.join('\n\n').trim();
      if (content) chunks.push({ source, heading: section.heading, content, tokenCount: estimateTokens(content) });
      const overlap: string[] = [];
      let ot = 0;
      for (let i = buf.length - 1; i >= 0 && ot < OVERLAP_TOKENS; i--) {
        overlap.unshift(buf[i]!);
        ot += estimateTokens(buf[i]!);
      }
      buf = overlap;
      overlapCount = overlap.length;
      bufTokens = ot;
    };

    for (const atom of atoms) {
      const t = estimateTokens(atom);
      if (bufTokens + t > MAX_TOKENS && buf.length - overlapCount > 0) flush();
      buf.push(atom);
      bufTokens += t;
    }
    if (buf.length - overlapCount > 0) flush(); // emit only if there's new content beyond the overlap
  }
  return chunks;
}

/** Group body lines into atoms: code fences and tables stay whole; blank lines separate paragraphs. */
function splitAtoms(lines: string[]): string[] {
  const atoms: string[] = [];
  let para: string[] = [];
  const flushPara = () => {
    const t = para.join('\n').trim();
    if (t) atoms.push(t);
    para = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trimStart().startsWith('```')) {
      flushPara();
      const block = [line];
      i++;
      while (i < lines.length) {
        block.push(lines[i]!);
        const fence = lines[i]!.trimStart().startsWith('```');
        i++;
        if (fence) break;
      }
      atoms.push(block.join('\n'));
    } else if (line.includes('|') && line.trim() !== '') {
      flushPara();
      const block: string[] = [];
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim() !== '') {
        block.push(lines[i]!);
        i++;
      }
      atoms.push(block.join('\n'));
    } else if (line.trim() === '') {
      flushPara();
      i++;
    } else {
      para.push(line);
      i++;
    }
  }
  flushPara();
  return atoms;
}

/** Last resort: split a single block that exceeds MAX_TOKENS on whitespace. */
function splitOversized(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let t = 0;
  for (const word of text.split(/\s+/)) {
    const wt = estimateTokens(word + ' ');
    if (t + wt > MAX_TOKENS && cur.length) {
      out.push(cur.join(' '));
      cur = [];
      t = 0;
    }
    cur.push(word);
    t += wt;
  }
  if (cur.length) out.push(cur.join(' '));
  return out;
}

// --- self-check: `npm run check` ---
function main() {
  const doc = [
    '# Guide',
    '',
    'Intro paragraph.',
    '',
    '## Retrieval',
    '',
    'Hybrid combines keyword and vector search.',
    '',
    '| feature | keyword | vector |',
    '|---|---|---|',
    '| exact term | yes | no |',
    '',
    '## Long',
    '',
    'word '.repeat(1500),
  ].join('\n');

  const chunks = chunkMarkdown('test.md', doc);
  assert(chunks.length >= 3, 'expected multiple chunks');
  assert(chunks.some((c) => c.heading.includes('Guide › Retrieval')), 'heading path preserved');
  assert(chunks.some((c) => c.content.includes('| feature | keyword | vector |')), 'table kept intact');
  assert(chunks.every((c) => c.content.trim().length > 0), 'no empty chunks');
  assert(chunks.filter((c) => c.heading.includes('Long')).length >= 2, 'oversized section split by size');
  console.log(`ok — chunker produced ${chunks.length} chunks from the sample`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
