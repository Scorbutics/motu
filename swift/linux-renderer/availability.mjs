// What an app does on the iOS it is compared with. Linux answers every `#available(iOS …, *)` with yes, whatever the
// version: an app would take the way it keeps for an iOS that came after (iOS 26's glass), which nothing here is, and which
// the oracle, iOS 18.5, does not take. `asOf(text, version)` reads the source as that iOS runs it:
//
//   if #available(iOS 26, *) { A } else { B }      B
//   guard #available(iOS 26, *) else { B }; rest    B
//   if #unavailable(iOS 26) { A } else { B }       A
//   @available(iOS 26, *) struct Glass { … }       nothing: only what is gone could name it
//   @available(iOS, unavailable) extension X { … }  nothing: iOS has not X
//   import FoundationModels                         nothing: a framework that iOS does not have
//
// Every line stays where it was. Null when nothing changes.

/** The oracle's iOS (ios-oracle.yml's pin). */
export const ORACLE = [18, 5];

/** Frameworks no iOS had before 26. */
const LATER = /^[ \t]*(?:@\w+(?:\([^)\n]*\))?[ \t]+)*(?:(?:public|internal|private|fileprivate|package)[ \t]+)?import[ \t]+(?:struct[ \t]+|class[ \t]+)?(?:FoundationModels|AlarmKit|PermissionKit|DeclaredAgeRange|EnergyKit|GeoToolbox|PaperKit|VisualIntelligence)\b[^\n]*/gm;

const lines = (s) => '\n'.repeat((s.match(/\n/g) ?? []).length);
const MODIFIER = /^(?:public|private|fileprivate|internal|open|package|static|final|override|mutating|nonmutating|nonisolated|lazy|weak|unowned|indirect|convenience|required|dynamic|consuming|borrowing|optional|prefix|postfix|infix|class(?=\s+(?:func|var|let|subscript)\b))\b(?:\s*\(\s*\w+\s*\))?/;

/** The text with comments' and string literals' characters as spaces, each at its place. */
function masked(text) {
  let out = '', i = 0;
  const blank = (stop) => { out += text.slice(i, stop).replace(/[^\n]/g, ' '); i = stop; };
  while (i < text.length) {
    if (text.startsWith('//', i)) { const end = text.indexOf('\n', i); blank(end < 0 ? text.length : end); continue; }
    if (text.startsWith('/*', i)) {
      let depth = 1, j = i + 2;
      while (j < text.length && depth) { if (text.startsWith('/*', j)) { depth++; j += 2; } else if (text.startsWith('*/', j)) { depth--; j += 2; } else j++; }
      blank(j); continue;
    }
    const raw = /^(#*)("""|")/.exec(text.slice(i, i + 12));
    if (raw && (raw[1] || text[i] === '"')) {
      const close = raw[2] + raw[1], escape = '\\' + raw[1];
      let j = i + raw[0].length;
      while (j < text.length && !text.startsWith(close, j)) {
        if (text.startsWith(escape, j)) {
          j += escape.length;
          // An interpolation may hold literals of its own.
          if (text[j] === '(') { let depth = 0; do { if (text[j] === '(') depth++; else if (text[j] === ')') depth--; else if (text[j] === '"' && raw[2] === '"') { j++; while (j < text.length && text[j] !== '"' && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1; } j++; } while (depth && j < text.length); continue; }
          j++; continue;
        }
        if (raw[2] === '"' && text[j] === '\n') break;
        j++;
      }
      // A mark is left: a literal is something, not nothing.
      const stop = Math.min(text.length, j + close.length);
      const at = out.length; blank(stop); out = `${out.slice(0, at)}"${out.slice(at + 1)}`; continue;
    }
    out += text[i]; i++;
  }
  return out;
}

const OPEN = { '(': ')', '[': ']', '{': '}' };
/** Past the bracket that closes the one at `i`. */
function past(m, i) {
  let depth = 0;
  for (; i < m.length; i++) { if (OPEN[m[i]]) depth++; else if (m[i] === ')' || m[i] === ']' || m[i] === '}') { depth--; if (!depth) return i + 1; } }
  return -1;
}
const space = (m, i) => { while (i < m.length && /\s/.test(m[i])) i++; return i; };

/** Whether `iOS 26.0, macOS 26, *` or `iOS, introduced: 26` names an iOS after `version`. */
function isLater(args, version) {
  // What iOS has not at all (`iOS, unavailable`), or no Swift may name any more (`swift, obsoleted: 1`), is named by none.
  if (/^\s*iOS\s*,\s*unavailable\b/.test(args) || /^\s*swift\s*,(?:[^,]*,)*?\s*obsoleted\s*:\s*[1-5]\b/.test(args)) return true;
  const said = /\biOS(?:ApplicationExtension)?\s+(\d+(?:\.\d+)*)/.exec(args) ?? /^\s*iOS\s*,(?:(?!deprecated|obsoleted).)*\bintroduced\s*:\s*(\d+(?:\.\d+)*)/s.exec(args);
  if (!said) return false;
  const v = said[1].split('.').map(Number);
  for (let i = 0; i < 3; i++) { const a = v[i] ?? 0, b = version[i] ?? 0; if (a !== b) return a > b; }
  return false;
}

/** The conditions from `i` to the brace of what they guard: [start, end] each, and where that brace is. */
function conditions(m, i, stop = /\{/) {
  const list = []; let start = i;
  while (i < m.length) {
    if (m[i] === '{' && stop.source === '\\{') { list.push([start, i]); return { list, at: i }; }
    if (stop.source !== '\\{' && /^else\b/.test(m.slice(i, i + 5)) && !/\w/.test(m[i - 1])) { list.push([start, i]); return { list, at: i }; }
    if (OPEN[m[i]]) { i = past(m, i); if (i < 0) return null; continue; }
    if (m[i] === ',') { list.push([start, i]); start = i + 1; }
    i++;
  }
  return null;
}

/** Past the statement of an `if` at `i` (its else branches with it), with its parts. */
function branch(m, i) {
  const c = conditions(m, i + 2); if (!c) return null;
  const end = past(m, c.at); if (end < 0) return null;
  const it = { start: i, conditions: c.list, body: [c.at, end], end };
  const next = space(m, end);
  if (/^else\b/.test(m.slice(next, next + 5))) {
    const at = space(m, next + 4);
    if (m[at] === '{') { const stop = past(m, at); if (stop < 0) return null; it.otherwise = { block: [at, stop] }; it.end = stop; }
    else if (/^if\b/.test(m.slice(at, at + 3))) { const chain = branch(m, at); if (!chain) return null; it.otherwise = { chain: [at, chain.end] }; it.end = chain.end; }
  }
  return it;
}

/** Past the declaration whose keyword is at `i`. */
function declaration(m, i) {
  const keyword = /^(?:struct|class|enum|actor|extension|protocol|func|init|subscript|var|let|typealias|case|import|macro|deinit|associatedtype|#Preview)\b/.exec(m.slice(i, i + 20))?.[0];
  if (!keyword) return -1;
  i += keyword.length;
  for (;;) {
    while (i < m.length && m[i] !== '\n' && m[i] !== '{' && m[i] !== ';' && m[i] !== '}') { if (OPEN[m[i]]) { i = past(m, i); if (i < 0) return -1; } else i++; }
    if (i >= m.length || m[i] === ';' || m[i] === '}') return i;
    if (m[i] === '{') {
      i = past(m, i); if (i < 0) return -1;
      if (keyword !== 'var' && keyword !== 'let') return i;
      // `= Style { … }()`, `= A { … }.b`: it goes on.
      const next = /^[ \t]*(?:[({.,=?:]|\n\s*\.)/.exec(m.slice(i, i + 200)); if (!next) return i;
      i += next[0].length - 1; if (m[i] === '.' || m[i] === ',' || m[i] === '=' || m[i] === '?' || m[i] === ':') i++;
      continue;
    }
    // A line's end: does it go on?
    const before = m.slice(0, i).trimEnd().at(-1), next = space(m, i);
    if (/[,:=&|+(\[<>-]/.test(before ?? '') || /^(?:\{|\.|where\b|->|async\b|throws\b|rethrows\b|=(?!=)|[&|?+:]|,)/.test(m.slice(next, next + 10))) { i = next; if (m[i] !== '{' && m[i] !== '\n') i++; continue; }
    return i;
  }
}

/** One change: [from, to, text], or null when there is none left. */
function change(text, m, version) {
  const from = /@available\s*\(|\b(if|guard)\b(?=[^{]*#(?:un)?available)/g;
  for (let found; (found = from.exec(m));) {
    const i = found.index;
    if (m[i] === '@') {
      const open = i + found[0].length - 1, close = past(m, open); if (close < 0) continue;
      if (/\*\s*,\s*unavailable\b/.test(m.slice(open, close)) || !isLater(m.slice(open + 1, close - 1), version)) continue;
      let j = space(m, close), start = i;
      for (;;) {
        const attribute = /^@[\w.]+/.exec(m.slice(j, j + 80));
        if (attribute) { j += attribute[0].length; if (m[j] === '(') { j = past(m, j); if (j < 0) break; } j = space(m, j); continue; }
        const modifier = MODIFIER.exec(m.slice(j, j + 60));
        if (modifier) { j = space(m, j + modifier[0].length); continue; }
        break;
      }
      const end = j < 0 ? -1 : declaration(m, j); if (end < 0) continue;
      // The attributes and modifiers written before it are its own.
      for (let back; (back = /(?:@[\w.]+(?:\([^()]*\))?|\b(?:public|private|fileprivate|internal|open|package|static|final|override|nonisolated))\s*$/.exec(m.slice(0, start)));) start = back.index;
      return [start, end, lines(text.slice(start, end))];
    }
    const isGuard = found[1] === 'guard';
    if (/[.\w#`]/.test(m[i - 1] ?? '')) continue;
    const c = isGuard ? conditions(m, i + 5, /else/) : branch(m, i); if (!c) continue;
    const list = isGuard ? c.list : c.conditions;
    const asks = (k, word) => { const q = new RegExp(`^\\s*#${word}\\s*\\(([^)]*)\\)\\s*$`).exec(m.slice(...list[k])); return !!q && isLater(q[1], version); };
    const never = list.some((_, k) => asks(k, 'available')), always = list.map((_, k) => asks(k, 'unavailable'));
    if (!never && !always.some(Boolean)) continue;
    // Without the conditions that always hold, in their lines.
    const rest = () => list.map((l, k) => [text.slice(...l), always[k]]).filter((l) => !l[1]).map((l) => l[0]).join(',') + list.map((l, k) => (always[k] ? lines(text.slice(...l)) : '')).join('');
    if (isGuard) {
      const at = space(m, c.at + 4); if (m[at] !== '{') continue;
      const end = past(m, at); if (end < 0) continue;
      if (!never) return [i, end, always.every(Boolean) ? lines(text.slice(i, end)) : `guard ${rest()}${text.slice(c.at, end)}`];
      // What follows is never reached: to the end of its block, or of its case.
      // A guard under `#if` ends with it.
      let stop = end, under = 0;
      while (stop < m.length && m[stop] !== '}') { if (OPEN[m[stop]]) { stop = past(m, stop); if (stop < 0) return null; } else if (m[stop] === '\n' && /^\s*(?:case\b[^\n]*:|default\s*:|@unknown\s+default)/.test(m.slice(stop, stop + 200))) break; else if (m[stop] === '#' && /^#if\b/.test(m.slice(stop, stop + 4))) { under++; stop++; } else if (m[stop] === '#' && /^#(?:endif|else)/.test(m.slice(stop, stop + 6))) { if (!under) break; if (m[stop + 2] === 'n') under--; stop++; } else stop++; }
      return [i, stop, lines(text.slice(i, at)) + text.slice(at + 1, end - 1) + lines(text.slice(end - 1, stop))];
    }
    const after = /(?<![#\w])else\s*$/.exec(m.slice(0, i));
    if (never) {
      const { block, chain } = c.otherwise ?? {};
      if (chain) return [i, c.end, lines(text.slice(i, chain[0])) + text.slice(...chain)];
      if (block) return after ? [i, c.end, lines(text.slice(i, block[0])) + text.slice(...block)] : [i, c.end, `${lines(text.slice(i, block[0]))} ${text.slice(block[0] + 1, block[1] - 1)} `];
      // A case must hold something.
      const alone = !after && /:\s*$/.test(m.slice(0, i)) && /^\s*(?:\}|case\b|default\b|@unknown\b)/.test(m.slice(c.end, c.end + 80));
      return [after ? after.index : i, c.end, (alone ? 'if false {}' : '') + lines(text.slice(after ? after.index : i, c.end))];
    }
    if (!always.every(Boolean)) return [i, c.body[0], `if ${rest()}`];
    return [i, c.end, (after ? lines(text.slice(i, c.body[0])) + text.slice(...c.body) : `${lines(text.slice(i, c.body[0]))} ${text.slice(c.body[0] + 1, c.body[1] - 1)} `) + lines(text.slice(c.body[1], c.end))];
  }
  return null;
}

export function asOf(text, version = ORACLE) {
  const now = text;
  text = text.replace(LATER, '');
  if (/available/.test(text)) for (let n = 0; n < 2000; n++) {
    const it = change(text, masked(text), version); if (!it) break;
    text = text.slice(0, it[0]) + it[2] + text.slice(it[1]);
  }
  return text === now ? null : text;
}
