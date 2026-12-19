#!/usr/bin/env node
// The agreement corpus (oracle role): pairs of small SwiftUI views, BEFORE and AFTER one edit of the
// kinds real commits make (edits.json, mined from oracle/coverage/apps.txt by mine-edits.mjs), for
// measuring whether the Linux engine shows an edit as iOS does (score.mjs).
//
//   node oracle/agreement/generate.mjs [count] [seed]     defaults: 100 pairs, seed 1
//
// Each base view is drawn from a small grammar of what screens are made of (stacks of text, symbols,
// buttons, labels, shapes, colours, spacers, dividers, with the modifiers apps put on them); the edit
// is drawn by the weight real commits give its kind. The pairs are cases of ApiCases, written to
// ApiCases/Sources/Agreement as `Agreement.<n>.before` / `.after`, and the catalog is written again
// (generate.mjs include). They are HELD OUT by construction: no fix may look at one; only score.mjs's
// totals are read.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const out = join(root, 'examples/ios-samples/ApiCases/Sources/Agreement');
const count = Number(process.argv[2] ?? 100);
let state = Number(process.argv[3] ?? 1) >>> 0;
/** mulberry32: the same seed, the same corpus. */
const random = () => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (xs) => xs[Math.floor(random() * xs.length)];
const chance = (p) => random() < p;
const weighted = (entries) => {
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let r = random() * total;
  for (const [x, w] of entries) if ((r -= w) < 0) return x;
  return entries[entries.length - 1][0];
};

// MARK: - Vocabulary

const words = ['Inbox', 'Today', 'Settings', 'Profile', 'Upcoming', 'Messages', 'Account', 'Notes', 'Library', 'Favorites',
  'Weekly summary', 'Recently added', 'No items yet', 'Sign in to sync', 'Last updated 2 min ago', 'Storage almost full',
  'Daily goal reached', 'Tap to add a photo', '3 new followers', 'Order #1042 shipped'];
const measured = ['globe', 'arrow.clockwise', 'trophy.fill', 'play.fill', 'pause.fill', 'star', 'square.and.arrow.up', 'magnifyingglass'];
const common = ['heart', 'gear', 'person', 'plus', 'trash', 'checkmark'];
const symbol = () => (chance(0.7) ? pick(measured) : pick(common));
const colors = ['.red', '.blue', '.green', '.orange', '.purple', '.gray', '.secondary', '.primary', '.pink', '.teal', '.indigo'];
const fonts = ['.largeTitle', '.title', '.title2', '.title3', '.headline', '.body', '.callout', '.subheadline', '.footnote', '.caption', '.system(size: 15)', '.system(size: 22, weight: .semibold)'];
const weights = ['.bold', '.semibold', '.medium', '.light', '.heavy'];
const spacings = ['nil', '0', '4', '8', '12', '16', '24'];
const paddings = ['', '4', '8', '12', '16', '.horizontal', '.vertical, 6', '.horizontal, 20', '.top, 10', '.bottom, 4'];
const hAlign = ['.leading', '.center', '.trailing'];
const vAlign = ['.top', '.center', '.bottom'];

// MARK: - Views as trees

/** A modifier and its arguments, kept as text. */
const mod = (name, args) => ({ name, args });
const modifiers = {
  padding: () => mod('padding', pick(paddings)),
  frame: () => pick([
    () => mod('frame', `width: ${pick([40, 60, 80, 120, 160])}, height: ${pick([20, 30, 44, 60])}`),
    () => mod('frame', `maxWidth: .infinity, alignment: ${pick(['.leading', '.center', '.trailing'])}`),
    () => mod('frame', `height: ${pick([24, 32, 44, 56])}`),
    () => mod('frame', `minWidth: ${pick([40, 80])}, maxWidth: ${pick([120, 200])}`),
  ])(),
  foregroundColor: () => mod('foregroundColor', pick(colors)),
  foregroundStyle: () => mod('foregroundStyle', pick(colors)),
  font: () => mod('font', pick(fonts)),
  fontWeight: () => mod('fontWeight', pick(weights)),
  background: () => mod('background', `Color${pick(colors.filter((c) => !['.primary', '.secondary'].includes(c)))}${chance(0.5) ? `.opacity(${pick([0.1, 0.2, 0.4])})` : ''}`),
  opacity: () => mod('opacity', pick(['0.3', '0.5', '0.7', '0.9'])),
  cornerRadius: () => mod('cornerRadius', pick(['4', '8', '12', '20'])),
  lineLimit: () => mod('lineLimit', pick(['1', '2', 'nil'])),
  shadow: () => mod('shadow', `radius: ${pick([1, 2, 4, 8])}`),
  fixedSize: () => mod('fixedSize', ''),
  multilineTextAlignment: () => mod('multilineTextAlignment', pick(hAlign)),
};
/** Which modifiers suit which views (a font on a colour does nothing). */
const fitting = {
  Text: ['padding', 'frame', 'foregroundColor', 'foregroundStyle', 'font', 'fontWeight', 'background', 'opacity', 'lineLimit', 'shadow', 'fixedSize', 'multilineTextAlignment'],
  Image: ['padding', 'frame', 'foregroundColor', 'foregroundStyle', 'font', 'background', 'opacity', 'shadow'],
  Label: ['padding', 'frame', 'foregroundColor', 'font', 'background', 'opacity'],
  Button: ['padding', 'frame', 'font', 'opacity', 'foregroundColor'],
  Shape: ['padding', 'frame', 'opacity', 'shadow'],
  Color: ['frame', 'opacity', 'cornerRadius', 'padding'],
  Stack: ['padding', 'frame', 'background', 'cornerRadius', 'opacity', 'foregroundColor', 'font', 'shadow'],
  Spacer: [],
  Divider: ['padding', 'frame'],
};

const leaves = {
  Text: () => ({ kind: 'Text', text: pick(words), mods: [] }),
  Image: () => ({ kind: 'Image', name: symbol(), mods: [] }),
  Label: () => ({ kind: 'Label', text: pick(words), name: symbol(), mods: [] }),
  Button: () => ({ kind: 'Button', text: pick(['Save', 'Continue', 'Cancel', 'Retry', 'Add', 'Share']), style: pick(['.bordered', '.borderedProminent', '.plain', '.borderless']), mods: [] }),
  Shape: () => ({ kind: 'Shape', shape: pick(['RoundedRectangle(cornerRadius: 8)', 'Circle()', 'Capsule()', 'Rectangle()']), fill: pick(colors.slice(0, 6)), mods: [mod('frame', `width: ${pick([24, 44, 80])}, height: ${pick([24, 44])}`)] }),
  Color: () => ({ kind: 'Color', color: pick(colors.slice(0, 6)), mods: [mod('frame', `height: ${pick([4, 20, 40])}`)] }),
  Spacer: () => ({ kind: 'Spacer', mods: [] }),
  Divider: () => ({ kind: 'Divider', mods: [] }),
};
const leafWeights = [['Text', 6], ['Image', 3], ['Label', 1.5], ['Button', 1.5], ['Shape', 1], ['Color', 0.8], ['Spacer', 1], ['Divider', 1]];

function stack(depth, axis = weighted([['VStack', 5], ['HStack', 4], ['ZStack', 1]])) {
  const n = 2 + Math.floor(random() * 3);
  const children = Array.from({ length: n }, () => (depth < 2 && chance(0.3) ? stack(depth + 1) : leaf()));
  const node = { kind: 'Stack', axis, spacing: axis === 'ZStack' ? null : pick(spacings), align: axis === 'VStack' ? pick(hAlign) : axis === 'HStack' ? pick(vAlign) : null, children, mods: [] };
  decorate(node, 0.35);
  return node;
}
function leaf() {
  const node = leaves[weighted(leafWeights)]();
  decorate(node, 0.45);
  return node;
}
function decorate(node, p) {
  const names = fitting[node.kind === 'Stack' ? 'Stack' : node.kind];
  while (names.length && chance(p) && node.mods.length < 3) {
    const name = pick(names);
    if (!node.mods.some((m) => m.name === name)) node.mods.push(modifiers[name]());
  }
}

/** Every node of a tree, with its parent. */
function nodes(tree, parent = null, out = []) {
  out.push({ node: tree, parent });
  for (const c of tree.children ?? []) nodes(c, tree, out);
  return out;
}

// MARK: - Edits, by the kinds real commits make

const mined = JSON.parse(readFileSync(join(here, 'edits.json'), 'utf8')).kinds;
const viewKinds = { Text: 'Text', Image: 'Image', Label: 'Label', Button: 'Button', VStack: 'Stack', HStack: 'Stack', ZStack: 'Stack', Spacer: 'Spacer', Divider: 'Divider', RoundedRectangle: 'Shape', Circle: 'Shape', Color: 'Color' };
/** Each mined kind this generator can make, with its weight. */
const kinds = Object.entries(mined).filter(([k]) => {
  const [verb, what] = k.split(' ');
  return ['add', 'remove', 'change'].includes(verb) && (modifiers[what] || viewKinds[what]);
});

/** Applies one edit of `kind` to the tree in place; false if the tree has nothing it applies to. */
function edit(tree, kind) {
  const [verb, what] = kind.split(' ');
  const all = nodes(tree);
  if (modifiers[what]) {
    const fits = all.filter(({ node }) => fitting[node.kind]?.includes(what));
    if (verb === 'add') {
      const free = fits.filter(({ node }) => !node.mods.some((m) => m.name === what));
      if (!free.length) return false;
      pick(free).node.mods.push(modifiers[what]());
      return true;
    }
    const having = fits.filter(({ node }) => node.mods.some((m) => m.name === what));
    if (!having.length) return false;
    const { node } = pick(having);
    const index = node.mods.findIndex((m) => m.name === what);
    if (verb === 'remove') { node.mods.splice(index, 1); return true; }
    for (let tries = 0; tries < 10; tries++) {
      const next = modifiers[what]();
      if (next.args !== node.mods[index].args) { node.mods[index] = next; return true; }
    }
    return false;
  }
  const leafKind = viewKinds[what];
  const stacks = all.filter(({ node }) => node.kind === 'Stack');
  const matching = all.filter(({ node, parent }) => parent && (node.kind === leafKind) && (leafKind !== 'Stack' || node.axis === what));
  if (verb === 'add') {
    const into = pick(stacks).node;
    const fresh = leafKind === 'Stack' ? stack(2, what) : leaves[leafKind]();
    into.children.splice(Math.floor(random() * (into.children.length + 1)), 0, fresh);
    return true;
  }
  if (!matching.length) return false;
  const { node, parent } = pick(matching);
  if (verb === 'remove') {
    if (parent.children.length < 2) return false;
    parent.children.splice(parent.children.indexOf(node), 1);
    return true;
  }
  // change: the view's own arguments.
  if (node.kind === 'Text' || node.kind === 'Label') { const t = pick(words.filter((w) => w !== node.text)); node.text = t; return true; }
  if (node.kind === 'Image') { node.name = pick([...measured, ...common].filter((s) => s !== node.name)); return true; }
  if (node.kind === 'Stack') {
    if (node.axis === 'ZStack') return false;
    node.spacing = pick(spacings.filter((s) => s !== node.spacing));
    return true;
  }
  if (node.kind === 'Button') { node.style = pick(['.bordered', '.borderedProminent', '.plain', '.borderless'].filter((s) => s !== node.style)); return true; }
  if (node.kind === 'Shape' || node.kind === 'Color') { node.mods[0] = mod('frame', `width: ${pick([30, 50, 90])}, height: ${pick([16, 30, 50])}`); return true; }
  return false;
}

// MARK: - Swift

const indent = (s, n) => s.split('\n').map((l) => ' '.repeat(n) + l).join('\n');
function swift(node) {
  let body;
  switch (node.kind) {
    case 'Text': body = `Text(${JSON.stringify(node.text)})`; break;
    case 'Image': body = `Image(systemName: ${JSON.stringify(node.name)})`; break;
    case 'Label': body = `Label(${JSON.stringify(node.text)}, systemImage: ${JSON.stringify(node.name)})`; break;
    case 'Button': body = `Button(${JSON.stringify(node.text)}) {}\n    .buttonStyle(${node.style})`; break;
    case 'Shape': body = `${node.shape}\n    .fill(Color${node.fill})`; break;
    case 'Color': body = `Color${node.color}`; break;
    case 'Spacer': body = 'Spacer()'; break;
    case 'Divider': body = 'Divider()'; break;
    case 'Stack': {
      const args = [node.align ? `alignment: ${node.align}` : null, node.spacing && node.spacing !== 'nil' ? `spacing: ${node.spacing}` : null].filter(Boolean).join(', ');
      body = `${node.axis}${args ? `(${args})` : ''} {\n${node.children.map((c) => indent(swift(c), 4)).join('\n')}\n}`;
      break;
    }
  }
  for (const m of node.mods) body += `\n    .${m.name}(${m.args})`;
  return body;
}

const header = (id) => `// GENERATED by oracle/agreement/generate.mjs: a pair of the agreement corpus (held out). Do not edit by hand.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

/// \`${id}\`
`;
function file(id, struct, tree) {
  return `${header(id)}struct ${struct}: View {
    var body: some View {
${indent(swift(tree), 8)}
        .frame(width: 320)
        .padding(8)
    }
}
`;
}

// MARK: - The corpus

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const made = {};
const pairs = {};
let n = 0;
while (n < count) {
  // The kind first, then a view it applies to: a kind's share is the share real commits give it.
  const kind = weighted(kinds);
  let base, before, tries = 0;
  do { base = stack(0); before = JSON.parse(JSON.stringify(base)); } while ((!edit(base, kind) || swift(before) === swift(base)) && ++tries < 50);
  if (tries >= 50) continue;
  n++;
  const tag = String(n).padStart(3, '0');
  writeFileSync(join(out, `Agreement_${tag}_before.swift`), file(`Agreement.${tag}.before`, `Agreement_${tag}_before`, before));
  writeFileSync(join(out, `Agreement_${tag}_after.swift`), file(`Agreement.${tag}.after`, `Agreement_${tag}_after`, base));
  pairs[`Agreement.${tag}`] = kind;
  made[kind.split(' ')[0]] = (made[kind.split(' ')[0]] ?? 0) + 1;
}
// Each pair's edit kind, for score.mjs's totals by kind.
writeFileSync(join(here, 'pairs.json'), `${JSON.stringify({ seed: Number(process.argv[3] ?? 1), pairs }, null, 1)}\n`);
console.error(`agreement: ${count} pairs (${Object.entries(made).map(([k, v]) => `${v} ${k}`).join(', ')}), seed ${process.argv[3] ?? 1}`);
// The catalog, written again with the pairs in it.
execFileSync('node', [join(root, 'oracle/coverage/generate.mjs'), 'include'], { stdio: 'inherit' });
