#!/usr/bin/env node
// Looks for faults in every app at once, without iOS: each app walked (launch.mjs walk: every control tapped, every
// form filled in), and what goes wrong gathered by cause, those that touch the most apps first.
//
//   node sweep.mjs walk <work dir> <out dir> [--seconds 60] [--jobs 3] owner/name …   the apps built in <work dir>
//   node sweep.mjs sources <apps dir> <out dir> [owner/name …]   what the apps ask for and this SwiftUI only takes
//   node sweep.mjs rank <out dir> [--compile <survey.json>]      every app looked at so far, in rank.json and rank.md
//
// `walk` and `sources` add to <out dir>, one file an app, so apps are looked at in batches as disk allows.
// What it finds is a suspicion, not a verdict: a tap that changes nothing may open a page elsewhere, as it does on iOS.
// How things look (sizes, spacing, colours) it cannot say: iOS does (record/). Held-out apps are refused.
// Exits 0 when every app was looked at, 1 when one crashed, 2 when one could not be run.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, '../..');
const held = JSON.parse(readFileSync(join(here, 'held-out.json'), 'utf8')).apps;
const args = process.argv.slice(2);
const option = (name, otherwise) => { const i = args.indexOf(`--${name}`); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const seconds = Number(option('seconds', 60)), jobs = Number(option('jobs', 3)), compile = option('compile', null);
const [command, ...rest] = args;
const file = (app) => app.replace('/', '__');
const allowed = (apps) => { for (const a of apps) if (held.includes(a)) { console.error(`${a} is held out`); process.exit(2); } return apps; };
const save = (dir, kind, app, value) => { mkdirSync(join(dir, kind), { recursive: true }); writeFileSync(join(dir, kind, `${file(app)}.json`), JSON.stringify(value, null, 1)); };

/** Lines the host says of every app, whatever it does: ours to write, and nothing is seen of them. */
const ALWAYS = /MOTU_RENDERER_READY|AttributeGraphAdditions|PlatformEnvironment|AccessibilityNode\.swift|AccessibilityLabeledContent|FeatureFlagsShims/;

/** A name of the app's own files or of a picture it made: not worth telling apart. */
const own = (s) => s.replace(/(named ')\/[^']*/, '$1(a file of its own)');
if (command === 'walk' && rest.length >= 3) await walk(resolve(rest[0]), resolve(rest[1]), allowed(rest.slice(2)));
else if (command === 'sources' && rest.length >= 2) sources(resolve(rest[0]), resolve(rest[1]), allowed(rest.slice(2)));
else if (command === 'rank' && rest.length === 1) rank(resolve(rest[0]));
else { console.error('usage: sweep.mjs walk <work dir> <out dir> owner/name … | sources <apps dir> <out dir> [owner/name …] | rank <out dir> [--compile <survey.json>]'); process.exit(2); }

async function walk(work, out, apps) {
  const queue = [...apps]; let worst = 0;
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let app; (app = queue.shift());) {
      const to = join(out, 'screens', file(app)); mkdirSync(to, { recursive: true });
      const child = spawn(process.execPath, [join(here, 'launch.mjs'), 'walk', work, app, to, String(seconds)], { stdio: ['ignore', 'pipe', 'pipe'] });
      let said = ''; child.stdout.on('data', (d) => said += d); child.stderr.on('data', (d) => said += d);
      const code = await new Promise((ok) => child.on('exit', (c) => ok(c ?? 2)));
      const report = join(to, 'walk.json');
      if (code === 2 || !existsSync(report)) { console.log(`${app}: could not be run: ${said.trim().slice(0, 200)}`); worst = 2; continue; }
      worst = Math.max(worst, code); console.log(said.trim());
      save(out, 'walked', app, JSON.parse(readFileSync(report, 'utf8')));
    }
  }));
  process.exit(worst);
}

/** Every .swift file under a folder, but tests, builds and packages' checkouts. */
function swift(dir) {
  return readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.swift') && !/(^|\/)(\.build|Pods|Carthage|[^/]*Tests?)\//.test(f)).map((f) => join(dir, f));
}

/** View modifiers of ours that give the view back as it was: an app that uses one asks for what it does not get. */
function ignored() {
  const nothing = new Map(), something = new Set();
  const fork = process.env.OPENSWIFTUI_DIR ?? resolve(repo, '../OpenSwiftUI');
  for (const dir of [join(repo, 'swift/linux-renderer/Sources/SwiftUI'), join(fork, 'Sources/OpenSwiftUI'), join(fork, 'Sources/OpenSwiftUICore')]) {
    for (const f of swift(dir)) {
      const text = readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, '');
      for (const m of text.matchAll(/func (\w+)\s*(?:<[^{]*?>)?\([^{]*?\)\s*->\s*some View[^{]*\{\s*([^\n]*)\n?\s*([^\n]*)/g)) {
        const body = m[2].trim() || m[3].trim();
        if (/^(return )?self\s*\}?$/.test(body)) nothing.set(m[1], f.slice(f.indexOf('/Sources/') + 9)); else something.add(m[1]);
      }
    }
  }
  return new Map([...nothing].map(([name, at]) => [name, { at, some: something.has(name) }]));
}

function sources(appsDir, out, apps) {
  const quiet = ignored(); console.log(`${quiet.size} modifiers here give the view back as it was`);
  if (!apps.length) apps = readdirSync(appsDir).filter((d) => d.includes('__')).map((d) => d.replace('__', '/')).filter((a) => !held.includes(a));
  for (const app of apps) {
    const uses = {};
    for (const f of swift(join(appsDir, file(app)))) {
      let text; try { text = readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, ''); } catch { continue; }
      for (const [, name] of text.matchAll(/\.(\w+)\s*[({]/g)) if (quiet.has(name)) uses[name] = (uses[name] ?? 0) + 1;
    }
    save(out, 'asked', app, Object.fromEntries(Object.entries(uses).map(([n, count]) => [n, { count, ...quiet.get(n) }])));
  }
  console.log(`${apps.length} apps read`);
}

function rank(out) {
  const causes = new Map(); let walked = 0, asked = 0;
  const add = (kind, cause, app, where) => { const k = `${kind}\n${cause}`; if (!causes.has(k)) causes.set(k, { kind, cause, apps: {} }); (causes.get(k).apps[app] ??= []).push(where); };
  const each = (kind, body) => { const dir = join(out, kind); if (existsSync(dir)) for (const f of readdirSync(dir)) body(f.replace(/\.json$/, '').replace('__', '/'), JSON.parse(readFileSync(join(dir, f), 'utf8'))); };
  each('walked', (app, r) => {
    walked++;
    for (const c of r.crashes) add('crash', c.why.replace(/^.*?(?=Fatal error|Program crashed|Signal)/, '').replace(/: Backtracing from.*/, ' (its backtrace is in its crash file)').replace(/\d{3,}/g, '#').slice(0, 160), app, c.path);
    // (A picture of one colour is 20 KB of base64 and more by a status bar's; a clock of circles says nothing, and is no blank page.)
    if (r.screens.length && r.screens.every((s) => !s.says.trim() && !(s.size > 40000))) add('blank', 'nothing is on its first screen', app, '(launch)');
    if (r.screens.length === 1 && r.still.length) add('stuck', 'no tap leads anywhere', app, r.still.slice(0, 3).join('; '));
    for (const f of r.untyped ?? []) add('typing', 'what is typed does not show', app, f);
    for (const s of r.slow) if (s.engine > 1000) add('slow', 'the engine takes over a second', app, `${s.path} (${s.ms} ms)`);
    for (const s of r.refused) add('refused', s.replace(/^.*?: /, '').replace(/'[^']*'/g, "'…'").slice(0, 120), app, s);
    for (const s of r.still) add('nothing', 'a tap changes nothing', app, s);
    for (const [line, count] of Object.entries(r.said)) {
      // (A crash is said once, as one; a line cut short by the next one is the same line.)
      if (ALWAYS.test(line) || /Fatal error|Backtracing/.test(line)) continue;
      const symbol = /No symbol named '([^']+)'/.exec(line);
      if (symbol) add('symbol', symbol[1], app, count);
      else if (/Modifying state during view update/.test(line)) add('warning', 'state is set during a view update', app, count);
      else if (/No (?:image|color) named '/.test(line)) add('asset', own(line.replace(/^.*?(No \w+ named '[^']*').*$/, '$1')), app, count);
      else if (/Publishing changes from within view updates/.test(line)) add('warning', 'an object publishes during a view update', app, count);
      else if (/warning|critical|unimplemented|not supported|stub/i.test(line)) add('warning', line.replace(/^.*category=[^\]]*\] /, '').slice(0, 160), app, count);
    }
  });
  each('asked', (app, uses) => { asked++; for (const [name, u] of Object.entries(uses)) add(u.some ? 'partly' : 'ignored', `.${name}`, app, u.count); });
  if (compile) for (const a of JSON.parse(readFileSync(resolve(compile), 'utf8')).apps) {
    if (held.includes(a.app)) continue;
    for (const g of a.gaps ?? []) add('compile', String(g.message ?? g.cause ?? g).slice(0, 160), a.app, g.count ?? 1);
  }
  const order = ['crash', 'blank', 'stuck', 'typing', 'slow', 'warning', 'refused', 'symbol', 'asset', 'compile', 'ignored', 'partly', 'nothing'];
  const means = { ignored: 'taken, and the view is as it was', partly: 'some of its forms are taken and do nothing: which one an app uses is to be read', nothing: 'may open a page elsewhere, as on iOS' };
  const all = [...causes.values()].map((c) => ({ ...c, count: Object.keys(c.apps).length })).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.count - a.count || a.cause.localeCompare(b.cause));
  writeFileSync(join(out, 'rank.json'), JSON.stringify({ walked, asked, causes: all }, null, 1));
  const lines = [`# Faults by cause`, '', `${walked} apps walked, ${asked} read.`];
  for (const kind of order) {
    const mine = all.filter((c) => c.kind === kind); if (!mine.length) continue;
    lines.push('', `## ${kind} (${new Set(mine.flatMap((c) => Object.keys(c.apps))).size} apps)`, '', ...(means[kind] ? [means[kind], ''] : []), '| apps | cause | where |', '|---|---|---|');
    for (const c of mine.slice(0, 40)) lines.push(`| ${c.count} | ${c.cause.replace(/[|\n]/g, ' ')} | ${Object.entries(c.apps).slice(0, 3).map(([a, w]) => `${a}: ${String(w[0]).slice(0, 60)}`).join('; ').replace(/[|\n]/g, ' ')} |`);
    if (mine.length > 40) lines.push('', `… and ${mine.length - 40} more in rank.json`);
  }
  writeFileSync(join(out, 'rank.md'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}
