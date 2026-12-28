// What a person downloads of an app's module, made smaller.
//
//   trimLocales(bytes, ['en'])  ICU's data cut to some languages. Foundation carries every language's names,
//                               formats and sort orders, dictionaries that find words in Thai or Chinese, and
//                               conversions from legacy text encodings: 34 MB of the module.
//   optimize(file, out)         binaryen's optimiser over the whole program, and no function names.
import { execFileSync } from 'node:child_process';

/** The dictionaries of languages written without spaces, by ICU's names. */
const DICTIONARIES = { cjdict: ['zh', 'ja'], thaidict: ['th'], khmerdict: ['km'], laodict: ['lo'], burmesedict: ['my'] };

/** Whether ICU keeps `name` (`curr/fr_CA.res`) for `languages`: what belongs to no language always stays. */
export function kept(name, languages) {
  if (name.endsWith('.cnv')) return false;
  const file = name.split('/').at(-1);
  const dictionary = DICTIONARIES[file.replace(/\.dict$/, '')];
  if (file.endsWith('.dict')) return !dictionary || dictionary.some((l) => languages.includes(l));
  if (file === 'res_index.res') return true;
  const locale = /^([a-z]{2,3})(_[A-Za-z0-9]*)*\.res$/.exec(file);
  return !locale || languages.includes(locale[1]);
}

/**
 * The module with ICU's data cut to `languages`, in place: the package keeps its address and format (a sorted
 * table of names and offsets, then the items, 16-byte aligned), and what it no longer fills is zeros. ICU
 * answers for a language that is not there as for one it never had: with its root's.
 * @param {Uint8Array} module @param {string[]} languages
 */
export function trimLocales(module, languages) {
  const bytes = Buffer.from(module);
  // UDataInfo: magic 0xda 0x27 two bytes in, the format "CmnD" twelve bytes in.
  let start = -1;
  for (let at = bytes.indexOf('CmnD'); at >= 0; at = bytes.indexOf('CmnD', at + 1)) if (bytes[at - 10] === 0xda && bytes[at - 9] === 0x27) { start = at - 12; break; }
  if (start < 0) throw new Error('no ICU data in the module: nothing to trim');
  const base = start + bytes.readUInt16LE(start), count = bytes.readUInt32LE(base);
  const items = Array.from({ length: count }, (_, i) => {
    const name = base + bytes.readUInt32LE(base + 4 + 8 * i), end = bytes.indexOf(0, name);
    return { name: bytes.toString('latin1', name, end), from: bytes.readUInt32LE(base + 8 + 8 * i) };
  });
  items.forEach((item, i) => { item.to = items[i + 1]?.from; });
  // The last item says nowhere where it ends: it stays where it is.
  const last = items.at(-1);
  const keep = items.filter((item) => item === last || kept(item.name.split('/').slice(1).join('/'), languages));
  const align = (n) => (n + 15) & ~15;
  const contents = keep.map((item) => (item === last ? null : Buffer.from(bytes.subarray(base + item.from, base + item.to))));
  bytes.fill(0, base, base + last.from);
  bytes.writeUInt32LE(keep.length, base);
  let names = 4 + 8 * keep.length, at = align(names + keep.reduce((n, item) => n + item.name.length + 1, 0));
  keep.forEach((item, i) => {
    bytes.writeUInt32LE(names, base + 4 + 8 * i);
    names += bytes.write(item.name, base + names, 'latin1') + 1;
    const content = contents[i];
    bytes.writeUInt32LE(content ? at : last.from, base + 8 + 8 * i);
    if (content) { content.copy(bytes, base + at); at = align(at + content.length); }
  });
  if (at > last.from) throw new Error('ICU data: the trimmed package is larger than the whole');
  return { bytes, kept: keep.length, of: count };
}

/** binaryen's native build: its JavaScript one takes many minutes over a module this size. */
export function optimize(file, out) {
  const tool = process.env.WASM_OPT ?? 'wasm-opt';
  try {
    execFileSync(tool, [file, '-o', out, '-O2', '--strip-debug', '--strip-producers', '--memory-packing'], { stdio: 'inherit' });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`${tool}: not found. Install binaryen (or name its wasm-opt in WASM_OPT), or stage with --optimize no`);
    throw e;
  }
}
