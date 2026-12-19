// Mines the KINDS of edits real commits make to SwiftUI view code (counts only, as oracle/coverage/
// mine.sh counts usage): for each commit's changed Swift lines, a SwiftUI modifier or container whose
// arguments changed, that was added, or that was removed. Usage: mine-edits.mjs <clones-dir> <weights.json>
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
const [dir, weightsPath] = process.argv.slice(2);
const weights = JSON.parse(readFileSync(weightsPath, 'utf8')).counts;
const modifiers = new Set(Object.keys(weights).filter((k) => /^View\.\w+\(/.test(k)).map((k) => k.slice(5, k.indexOf('('))));
const containers = new Set(['VStack', 'HStack', 'ZStack', 'Text', 'Image', 'Label', 'Button', 'Spacer', 'Divider', 'LazyVGrid', 'Grid', 'List', 'Section', 'RoundedRectangle', 'Circle', 'Color']);
const calls = (line) => {
  const out = new Map();
  for (const m of line.matchAll(/(?:^|[^\w])\.?([A-Za-z]\w*)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
    const name = m[1], isMod = line.includes(`.${name}(`);
    if ((isMod && modifiers.has(name)) || (!isMod && containers.has(name))) out.set(name, m[2].trim());
  }
  return out;
};
const counts = {}; let commits = 0, hunks = 0;
const bump = (k) => { counts[k] = (counts[k] ?? 0) + 1; };
for (const repo of readdirSync(dir)) {
  let log;
  try { log = execFileSync('git', ['-C', `${dir}/${repo}`, 'log', '-p', '-U0', '--no-merges', '-n', '400', '--format=format:@@COMMIT', 'HEAD', '--', '*.swift'], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'], timeout: 600000 }).toString(); } catch { console.error('skip', repo); continue; }
  for (const commit of log.split('@@COMMIT').slice(1)) {
    if (!/SwiftUI|some View/.test(commit)) continue;
    commits++;
    for (const hunk of commit.split(/\n@@ [^\n]*@@[^\n]*\n/).slice(1)) {
      hunks++;
      const lines = hunk.split('\n');
      const minus = lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).map((l) => calls(l.slice(1)));
      const plus = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => calls(l.slice(1)));
      const before = new Map(), after = new Map();
      for (const m of minus) for (const [k, v] of m) before.set(k, [...(before.get(k) ?? []), v]);
      for (const m of plus) for (const [k, v] of m) after.set(k, [...(after.get(k) ?? []), v]);
      for (const k of new Set([...before.keys(), ...after.keys()])) {
        const b = before.get(k) ?? [], a = after.get(k) ?? [];
        if (b.length && a.length) { if (b.join('|') !== a.join('|')) bump(`change ${k}`); }
        else if (a.length) bump(`add ${k}`);
        else bump(`remove ${k}`);
      }
    }
  }
  console.error(repo, 'done');
}
const total = Object.values(counts).reduce((a, b) => a + b, 0);
console.log(JSON.stringify({ about: 'Kinds of edits real commits make to SwiftUI view code (oracle/agreement/mine-edits.mjs over oracle/coverage/apps.txt, last 400 commits touching Swift each): counts only.', commits, hunks, total, kinds: Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1])) }, null, 1));
