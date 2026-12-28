#!/usr/bin/env node
// The weak symbols an archive's objects define (C++ inline functions, templates, vtables), marked hidden,
// as -fvisibility=hidden would have compiled them: copies of the archives, no object compiled again.
//   node link/hide-weak.js <out dir> <archive.a>…
// Why: in a SIDE_MODULE wasm-ld leaves a weak symbol replaceable by another module's, -Bsymbolic or not. The
// module then imports its own functions by name: each thread resolves them in JS as it loads the module, and
// each call goes through that import. Hidden, they still merge between the objects of the link.
// The flag is a bit of the symbol table's flags (tool-conventions, Linking.md): no size changes.
"use strict";
const fs = require("fs");
const path = require("path");
const WEAK = 1, LOCAL = 2, HIDDEN = 4, UNDEFINED = 0x10, EXPORTED = 0x20;

function hideWeak(b, start, end) {
  let p = start + 8, hidden = 0;
  const leb = () => { let r = 0, s = 0, x; do { x = b[p++]; r += (x & 127) * 2 ** s; s += 7; } while (x & 128); return r; };
  const skip = () => { const n = leb(); p += n; }; // (not p += leb(): p is read before leb moves it)
  while (p < end) {
    const id = b[p++], size = leb(), next = p + size;
    if (id === 0) {
      const n = leb(), name = b.toString("latin1", p, p + n); p += n;
      if (name === "linking") {
        if (leb() !== 2) throw new Error("linking section: not version 2");
        while (p < next) {
          const type = b[p++], len = leb(), after = p + len;
          if (type === 8) { // WASM_SYMBOL_TABLE
            for (let count = leb(); count > 0; count--) {
              const kind = b[p++], at = p, flags = leb();
              if ((flags & WEAK) && !(flags & (LOCAL | HIDDEN | UNDEFINED | EXPORTED))) { b[at] |= HIDDEN; hidden++; }
              if (kind === 1) { // data: its name, then (defined) its segment, offset and size
                skip();
                if (!(flags & UNDEFINED)) { leb(); leb(); leb(); }
              } else if (kind === 3) leb(); // section
              else { leb(); if (!(flags & UNDEFINED) || (flags & 0x40)) skip(); } // function, global, tag, table
            }
            if (p !== after) throw new Error("symbol table: read to " + p + ", ends at " + after);
          }
          p = after;
        }
      }
    }
    p = next;
  }
  return hidden;
}

const [out, ...archives] = process.argv.slice(2);
if (!archives.length) { console.error("usage: node link/hide-weak.js <out dir> <archive.a>…"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
let total = 0, objects = 0;
for (const file of archives) {
  const b = fs.readFileSync(file);
  if (b.toString("latin1", 0, 8) !== "!<arch>\n") throw new Error(file + ": not an archive (a thin one?)");
  for (let p = 8; p + 60 <= b.length;) {
    const size = Number(b.toString("latin1", p + 48, p + 58)), start = p + 60;
    if (b.toString("latin1", start, start + 4) === "\0asm") { total += hideWeak(b, start, start + size); objects++; }
    p = start + size + (size & 1);
  }
  fs.writeFileSync(path.join(out, path.basename(file)), b);
}
console.log(`hide-weak: ${total} symbols in ${objects} objects of ${archives.length} archives`);
