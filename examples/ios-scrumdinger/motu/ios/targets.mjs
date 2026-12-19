// What the registry must mount by name, one per line: each iOS island's `target`, and `root <target>`
// for each region root. Read from the motu project's own declarations (src/**: nativeElement in
// *.island.ts, nativeRoot in *.archipelago.ts, with platform 'ios').
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const targets = new Set();
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.island\.ts$/.test(name)) {
      const text = readFileSync(p, 'utf8');
      if (!/platform:\s*'ios'/.test(text)) continue;
      for (const m of text.matchAll(/target:\s*'([^']+)'/g)) targets.add(m[1]);
    } else if (/\.archipelago\.ts$/.test(name)) {
      const text = readFileSync(p, 'utf8');
      for (const m of text.matchAll(/nativeRoot\(\s*\{\s*platform:\s*'ios',\s*target:\s*'([^']+)'/g)) targets.add(`root ${m[1]}`);
    }
  }
};
walk(src);
process.stdout.write([...targets].sort().join('\n') + '\n');
