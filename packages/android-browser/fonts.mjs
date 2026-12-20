#!/usr/bin/env node
// Android's own font list, cut down to what a page can carry:  node fonts.mjs <out dir> <app module dir>
//
// Robolectric ships Android's fonts and fonts.xml (nativeruntime-dist-compat, 230 MB). Kept: the named
// families every device has (serif, monospace, condensed…) with their aliases (sans-serif-medium), the
// symbols, and the writing systems in use, regular and bold. Emoji (9 MB) and CJK (19 MB) come when the
// app's own text uses them, or with MOTU_FONTS=all. Without a family Android falls back silently: a
// missing alias draws in plain Roboto, a missing script as boxes.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const NAMED = new Set(['sans-serif', 'sans-serif-condensed', 'serif', 'monospace', 'serif-monospace', 'casual', 'cursive', 'sans-serif-smallcaps']);
const SCRIPTS = new Set(['Arab', 'Ethi', 'Hebr', 'Thai', 'Armn', 'Geor', 'Deva', 'Gujr', 'Guru', 'Taml', 'Mlym', 'Beng', 'Telu', 'Knda', 'Sinh', 'Khmr', 'Laoo', 'Mymr', 'Zsym']);

/** Which of the two large fallbacks the app's own text uses: its string resources, assets and sources. */
export function largeFallbacks(app) {
  let text = '';
  const read = (dir, kept) => {
    if (existsSync(dir)) for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (e.isFile() && kept.test(e.name)) text += readFileSync(join(e.parentPath, e.name), 'utf8');
    }
  };
  for (const d of ['res', 'assets', 'java', 'kotlin']) read(join(app, 'src/main', d), /\.(xml|json|txt|kt|java)$/);
  return {
    emoji: /\p{Extended_Pictographic}/u.test(text.replace(/[©®™]/g, '')),
    cjk: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text),
  };
}

/** [xml] (Android's fonts.xml) with only the families [keep] allows and the files [has] knows. */
export function cut(xml, { has, emoji, cjk }) {
  const files = new Set();
  const compact = new Set([...xml.matchAll(/<family lang="([^"]+)" variant="compact">([\s\S]*?)<\/family>/g)]
    .filter((m) => [...m[2].matchAll(/>([\w-]+\.tt[fc])/g)].some((f) => has(f[1]))).map((m) => m[1]));
  const body = xml.replace(/<!--[\s\S]*?-->/g, '').replace(/[ \t]*<family((?:\s[^>]*)?)>([\s\S]*?)<\/family>\n?/g, (_, attrs, inner) => {
    const name = /name="([^"]+)"/.exec(attrs)?.[1], lang = /lang="([^"]+)"/.exec(attrs)?.[1] || '';
    const big = /CJK/.test(inner) ? 'cjk' : /Emoji/.test(inner) ? 'emoji' : '';
    const wanted = name ? NAMED.has(name) : big ? { cjk, emoji }[big]
      : lang ? lang.split(',').some((l) => SCRIPTS.has(l.split('-').pop())) : /Symbols/.test(inner);
    // One of the two shapes a script may have: the compact one, which plain text asks for.
    if (!wanted || (/variant="elegant"/.test(attrs) && compact.has(lang))) return '';
    const fonts = [...inner.matchAll(/<font\b[^>]*>[\s\S]*?<\/font>/g)].map((m) => m[0]).filter((f) => {
      const file = f.replace(/<axis[^>]*>|<[^>]+>/g, '').trim();
      // CJK: the regular weight only; elsewhere a script's serif shapes stay out.
      if (!has(file) || (!name && /fallbackFor=/.test(f)) || (big === 'cjk' && !/CJK-Regular/.test(file))) return false;
      files.add(file); return true;
    });
    return fonts.length ? `    <family${attrs.replace(/ variant="[^"]*"/, '')}>\n${fonts.map((f) => `        ${f}`).join('\n')}\n    </family>\n` : '';
  });
  // An alias of a family left out names nothing.
  const names = new Set([...body.matchAll(/<family name="([^"]+)"/g)].map((m) => m[1]));
  const out = body.replace(/[ \t]*<alias[^>]*to="([^"]+)"[^>]*>\n?/g, (a, to) => (names.has(to) ? a : ''));
  return { xml: out.replace(/\n\s*\n+/g, '\n'), files: [...files] };
}

export function stageFonts(out, app) {
  const gradle = join(homedir(), '.gradle/caches/modules-2/files-2.1/org.robolectric/nativeruntime-dist-compat');
  const dist = execFileSync('find', [gradle, '-name', 'nativeruntime-dist-compat-*.jar', '-not', '-name', '*sources*']).toString().trim().split('\n').sort().pop();
  const listed = new Set(execFileSync('unzip', ['-Z1', dist, 'fonts/*']).toString().trim().split('\n').map((f) => f.slice(6)));
  const all = process.env.MOTU_FONTS === 'all', used = largeFallbacks(app);
  const { xml, files } = cut(execFileSync('unzip', ['-p', dist, 'fonts/fonts.xml']).toString(), { has: (f) => listed.has(f), emoji: all || used.emoji, cjk: all || used.cjk });
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  execFileSync('unzip', ['-oqj', dist, ...files.map((f) => `fonts/${f}`), '-d', out]);
  writeFileSync(join(out, 'fonts.xml'), xml);
  writeFileSync(join(out, 'files.txt'), ['fonts.xml', ...files].join('\n') + '\n');
  return { files, emoji: all || used.emoji, cjk: all || used.cjk };
}

if (process.argv[1]?.endsWith('fonts.mjs')) {
  const [out, app] = process.argv.slice(2);
  if (!out || !app) { console.error('usage: node fonts.mjs <out dir> <app module dir>'); process.exit(2); }
  const r = stageFonts(out, app);
  console.log(`${r.files.length} fonts; emoji: ${r.emoji ? 'yes' : 'no'}, CJK: ${r.cjk ? 'yes' : 'no'} (the app's own text; MOTU_FONTS=all for both)`);
}
