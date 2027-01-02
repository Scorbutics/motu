// An app whose code is partly Kotlin (Kotlin Multiplatform): the Kotlin is a second WebAssembly module, made by
// packages/ios-kmp, beside the app's Swift. Each calls the other's functions; numbers cross as they are, and
// what is in the Swift module's memory (text, bytes, SQLite's rows) is read and written here.
//
//   const kotlin = await loadKotlin(base);
//   instantiate(module, { ...imports, motu_kmp: kotlin.exports });   kotlin.connect(instance)
const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** What packages/ios-kmp's Kotlin asks of the page (runtime-wasm/), over the Swift module's [exports()]. */
function bridge(exports) {
  let bytes = new Uint8Array(0);
  let view = new DataView(bytes.buffer);
  // The memory's buffer is another one each time it grows.
  const now = () => { const b = exports().memory.buffer; if (bytes.buffer !== b) { bytes = new Uint8Array(b); view = new DataView(b); } return bytes; };
  const string = (p, n) => decoder.decode(now().subarray(p, p + n));
  const cString = (p) => { const m = now(); return string(p, m.indexOf(0, p) - p); };
  /** Text in the module's memory, ended by a zero: the callee's to free. */
  const text = (s) => { const b = encoder.encode(s), p = exports().motu_sql_alloc(b.length + 1), m = now(); m.set(b, p); m[p + b.length] = 0; return [p, b.length]; };
  const withText = (s, use) => { const [p] = text(s); try { return use(p); } finally { exports().motu_sql_free(p); } };
  return {
    string,
    byte: (p) => (now()[p] << 24) >> 24,
    int: (p) => { now(); return view.getInt32(p, true); },
    setByte: (p, v) => { now()[p] = v; },
    setInt: (p, v) => { now(); view.setInt32(p, v, true); },
    call: (f, context, what, value, next) => { exports().__indirect_function_table.get(f)(context, what, value, next); },
    sql: {
      open: (name) => withText(name, (p) => exports().motu_sql_open(p)),
      close: (db) => exports().motu_sql_close(db),
      prepare: (db, sql) => withText(sql, (p) => exports().motu_sql_prepare(db, p)),
      step: (s) => exports().motu_sql_step(s),
      reset: (s) => exports().motu_sql_reset(s),
      finalize: (s) => exports().motu_sql_finalize(s),
      error: (db) => cString(exports().motu_sql_error(db)),
      changes: (db) => exports().motu_sql_changes(db),
      bindNull: (s, i) => exports().motu_sql_bind_null(s, i),
      bindLong: (s, i, v) => exports().motu_sql_bind_long(s, i, v),
      bindDouble: (s, i, v) => exports().motu_sql_bind_double(s, i, v),
      bindText: (s, i, v) => { const [p, n] = text(v); exports().motu_sql_bind_text(s, i, p, n); },
      /** Where the bytes go, once the statement has room for them. */
      bindBlob: (s, i, n) => { const p = exports().motu_sql_alloc(n); exports().motu_sql_bind_blob(s, i, p, n); return p; },
      isNull: (s, i) => exports().motu_sql_type(s, i) === 5,
      long: (s, i) => exports().motu_sql_long(s, i),
      double: (s, i) => exports().motu_sql_double(s, i),
      text: (s, i) => { const p = exports().motu_sql_text(s, i); return string(p, exports().motu_sql_bytes(s, i)); },
      blob: (s, i) => exports().motu_sql_blob(s, i),
      bytes: (s, i) => exports().motu_sql_bytes(s, i),
    },
  };
}

/** Whether a compiled app module calls Kotlin. */
export const callsKotlin = (module) => WebAssembly.Module.imports(module).some((i) => i.module === 'motu_kmp');

/** The app's Kotlin, started: its `exports`, for the app's module to import, and `connect` to that module. */
export async function loadKotlin(base) {
  let app = null;
  globalThis.motuKmp = bridge(() => app);
  const exports = await import(new URL('kotlin/kotlin.mjs', base).href);
  return { exports, connect: (instance) => { app = instance.exports; } };
}
