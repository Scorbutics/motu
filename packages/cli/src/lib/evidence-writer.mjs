// Appends a kept flow to an evidence file, at the end of the literal its export opens — the one writer
// `motu lab console`'s `keep` (a lab's `export const flows = { … }`) and `motu lagoon try --keep` (a
// region's `export const scenarios = [ … ]`) share. The end is found by counting brackets from the
// export's own opening one, skipping strings and comments, so whatever follows the literal (another
// export, a trailing array) is never written into. A file it cannot read that way is refused with the
// literal, for a person to place.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** Where the literal opened at `open` closes: the index of its closing bracket, or -1. */
function closing(text, open) {
  const pair = { '{': '}', '[': ']' };
  const stack = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) return -1; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2); if (i < 0) return -1; i++; continue; }
    if (c === '{' || c === '[') stack.push(pair[c]);
    else if (c === '}' || c === ']') {
      if (stack.pop() !== c) return -1;
      if (!stack.length) return i;
    }
  }
  return -1;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Appends `entry` (source text, no trailing comma) as the last member of `export const <name> … = {` or
 * `= [`. `exists` is a regex source for the same entry already being there (a duplicate flow name),
 * checked inside the literal only. `create`, when the file does not exist, is the whole file to write
 * around the entry. Returns `{ ok }` or `{ ok: false, why }`.
 */
export function appendEvidence(file, { name, entry, exists, create }) {
  if (!existsSync(file)) {
    if (!create) return { ok: false, why: `${file} does not exist` };
    writeFileSync(file, create(entry));
    return { ok: true };
  }
  const text = readFileSync(file, 'utf8');
  const m = new RegExp(`export\\s+const\\s+${escape(name)}\\b[^=]*=\\s*([\\[{])`).exec(text);
  if (!m) return { ok: false, why: `no \`export const ${name} = …\` in ${file}` };
  const open = m.index + m[0].length - 1;
  const end = closing(text, open);
  if (end < 0) return { ok: false, why: `could not find where \`${name}\` ends in ${file}` };
  if (exists && new RegExp(exists).test(text.slice(open, end))) return { ok: false, why: 'already there' };
  const before = text.slice(0, end).replace(/\s*$/, '');
  const sep = before.endsWith('{') || before.endsWith('[') || before.endsWith(',') ? '' : ',';
  writeFileSync(file, `${before}${sep}\n  ${entry},\n${text.slice(end)}`);
  return { ok: true };
}

/** A lab flow: `"<name>": {…}` in `flows`. */
export function appendLabFlow(file, name, flow) {
  const literal = `${JSON.stringify(name)}: ${JSON.stringify(flow)}`;
  const key = `(^|[\\s{,])(${escape(JSON.stringify(name))}|'${escape(name)}')\\s*:`;
  const r = appendEvidence(file, {
    name: 'flows', entry: literal, exists: key,
    create: (entry) => `// Lab evidence: flows the product must hold (motu lab check). Kept from \`motu lab console\`.\nexport const flows = {\n  ${entry},\n};\n`,
  });
  return r.ok ? r : { ...r, why: r.why === 'already there' ? `a flow named "${name}" is already there` : r.why, literal: `  ${literal},` };
}

/** A region flow: `{ name, … }` in `scenarios`. */
export function appendRegionFlow(file, flow) {
  const literal = JSON.stringify(flow);
  const r = appendEvidence(file, { name: 'scenarios', entry: literal, exists: `["']?name["']?\\s*:\\s*(${escape(JSON.stringify(flow.name))}|'${escape(flow.name)}')` });
  return r.ok ? r : { ...r, why: r.why === 'already there' ? `a flow named "${flow.name}" is already there` : r.why, literal: `  ${literal},` };
}
