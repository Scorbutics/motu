// A WASI preview1 for one module in a browser worker: an in-memory file system rooted at the
// preopened "/", the environment and arguments given, standard output and error as lines, the
// clocks, random numbers. What the iOS engine's module calls (its imports), and no more: a call with
// no meaning here (links, renames, timestamps of files) answers ENOSYS or succeeds doing nothing.
const E = { SUCCESS: 0, BADF: 8, EXIST: 20, INVAL: 28, ISDIR: 31, NOENT: 44, NOSYS: 52, NOTDIR: 54, NOTEMPTY: 55 };
const FILETYPE = { CHARACTER_DEVICE: 2, DIRECTORY: 3, REGULAR_FILE: 4 };
const O = { CREAT: 1, DIRECTORY: 2, EXCL: 4, TRUNC: 8 };
const FD_APPEND = 1;

export class WasiExit extends Error {
  constructor(code) { super(`exit ${code}`); this.code = code; }
}

/** A file: bytes that grow; a directory: a map of names. */
class Node {
  constructor(dir) { this.dir = dir ? new Map() : null; this.data = new Uint8Array(0); this.size = 0; this.ino = Node.next++; }
  get isDir() { return this.dir !== null; }
  bytes() { return this.data.subarray(0, this.size); }
  ensure(size) {
    if (size <= this.data.length) return;
    const grown = new Uint8Array(Math.max(size, this.data.length * 2, 64));
    grown.set(this.bytes());
    this.data = grown;
  }
}
Node.next = 1;

export class Wasi {
  /**
   * @param {{args?: string[], env?: Record<string,string>, stdout?: (line: string) => void, stderr?: (line: string) => void}} options
   */
  constructor({ args = ['module'], env = {}, stdout = console.log, stderr = console.warn } = {}) {
    this.args = args;
    this.env = Object.entries(env).map(([k, v]) => `${k}=${v}`);
    this.root = new Node(true);
    this.out = { 1: { line: '', sink: stdout }, 2: { line: '', sink: stderr } };
    // 0-2: standard streams; 3: the preopened "/".
    this.fds = new Map([[0, { stream: 0 }], [1, { stream: 1 }], [2, { stream: 2 }], [3, { node: this.root, path: '/', preopen: true }]]);
    this.nextFd = 4;
    this.memory = null;
    this.imports = { wasi_snapshot_preview1: this.functions() };
  }

  /** Attach the instance's memory (after instantiation). */
  start(instance) { this.memory = instance.exports.memory; }

  /** Adds a file at an absolute path, making its directories. */
  writeFile(path, bytes) {
    const parts = path.split('/').filter(Boolean);
    let dir = this.root;
    for (const part of parts.slice(0, -1)) {
      if (!dir.dir.has(part)) dir.dir.set(part, new Node(true));
      dir = dir.dir.get(part);
    }
    const file = new Node(false);
    file.ensure(bytes.length);
    file.data.set(bytes);
    file.size = bytes.length;
    dir.dir.set(parts.at(-1), file);
  }

  readFile(path) {
    const node = this.lookup(this.root, path.replace(/^\//, ''));
    return node && !node.isDir ? node.bytes().slice() : null;
  }

  /** Foundation 6.3 on WASI names a localized resource one letter short (`en.lproj/Localizable.string`: the buffer
   * CFFileUtilities.c, `_CFIterateDirectory`, builds the path in leaves no room for the slash). The file it means,
   * when only one can be. */
  localized(base, path) {
    const [, folder, name] = path.match(/^(.*\.lproj)\/([^/]+)$/) ?? [];
    const files = folder && this.lookup(base, folder)?.dir;
    const meant = files ? [...files.keys()].filter((f) => f.length === name.length + 1 && f.startsWith(name)) : [];
    return meant.length === 1 ? files.get(meant[0]) : undefined;
  }

  lookup(base, path) {
    let node = base;
    const stack = [];
    for (const part of path.split('/')) {
      if (part === '' || part === '.') continue;
      if (part === '..') { node = stack.pop() ?? this.root; continue; }
      if (!node.isDir) return null;
      const next = node.dir.get(part);
      if (!next) return null;
      stack.push(node);
      node = next;
    }
    return node;
  }

  parentAndName(base, path) {
    const parts = path.split('/').filter((p) => p !== '' && p !== '.');
    const name = parts.pop();
    const parent = this.lookup(base, parts.join('/'));
    return { parent, name };
  }

  functions() {
    const mem = () => new DataView(this.memory.buffer);
    const u8 = () => new Uint8Array(this.memory.buffer);
    const str = (ptr, len) => new TextDecoder().decode(u8().subarray(ptr, ptr + len));
    const encoder = new TextEncoder();
    const iovs = (ptr, count) => Array.from({ length: count }, (_, i) => ({ buf: mem().getUint32(ptr + i * 8, true), len: mem().getUint32(ptr + i * 8 + 4, true) }));
    const fdOf = (fd) => this.fds.get(fd);
    const writeList = (list, ptrsPtr, bufPtr) => {
      let at = bufPtr;
      list.forEach((s, i) => {
        const bytes = encoder.encode(s + '\0');
        mem().setUint32(ptrsPtr + i * 4, at, true);
        u8().set(bytes, at);
        at += bytes.length;
      });
      return E.SUCCESS;
    };
    const sizes = (list, countPtr, sizePtr) => {
      mem().setUint32(countPtr, list.length, true);
      mem().setUint32(sizePtr, list.reduce((n, s) => n + encoder.encode(s).length + 1, 0), true);
      return E.SUCCESS;
    };
    const filestat = (ptr, node) => {
      const v = mem();
      v.setBigUint64(ptr, 0n, true);
      v.setBigUint64(ptr + 8, BigInt(node ? node.ino : 0), true);
      v.setUint8(ptr + 16, node ? (node.isDir ? FILETYPE.DIRECTORY : FILETYPE.REGULAR_FILE) : FILETYPE.CHARACTER_DEVICE);
      v.setBigUint64(ptr + 24, 1n, true);
      v.setBigUint64(ptr + 32, BigInt(node && !node.isDir ? node.size : 0), true);
      v.setBigUint64(ptr + 40, 0n, true);
      v.setBigUint64(ptr + 48, 0n, true);
      v.setBigUint64(ptr + 56, 0n, true);
      return E.SUCCESS;
    };
    const flush = (stream, bytes) => {
      const o = this.out[stream];
      o.line += new TextDecoder().decode(bytes);
      let nl;
      while ((nl = o.line.indexOf('\n')) >= 0) { o.sink(o.line.slice(0, nl)); o.line = o.line.slice(nl + 1); }
    };
    const read = (entry, list, position) => {
      const data = entry.node.bytes();
      let pos = position ?? entry.pos ?? 0, total = 0;
      for (const { buf, len } of list) {
        const n = Math.max(0, Math.min(len, data.length - pos));
        u8().set(data.subarray(pos, pos + n), buf);
        pos += n; total += n;
        if (n < len) break;
      }
      if (position === undefined) entry.pos = pos;
      return total;
    };
    return {
      args_get: (argv, buf) => writeList(this.args, argv, buf),
      args_sizes_get: (count, size) => sizes(this.args, count, size),
      environ_get: (env, buf) => writeList(this.env, env, buf),
      environ_sizes_get: (count, size) => sizes(this.env, count, size),
      clock_res_get: (_id, ptr) => { mem().setBigUint64(ptr, 1000n, true); return E.SUCCESS; },
      clock_time_get: (id, _precision, ptr) => {
        const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.round((performance.timeOrigin + performance.now()) * 1e6));
        mem().setBigUint64(ptr, ns, true);
        return E.SUCCESS;
      },
      random_get: (ptr, len) => {
        for (let at = 0; at < len; at += 65536) crypto.getRandomValues(u8().subarray(ptr + at, ptr + Math.min(len, at + 65536)));
        return E.SUCCESS;
      },
      proc_exit: (code) => { throw new WasiExit(code); },
      poll_oneoff: (_in, _out, _n, eventsPtr) => { mem().setUint32(eventsPtr, 0, true); return E.SUCCESS; },
      // One thread: there is no other to let run.
      sched_yield: () => E.SUCCESS,
      fd_close: (fd) => { if (!this.fds.has(fd)) return E.BADF; if (fd > 3) this.fds.delete(fd); return E.SUCCESS; },
      fd_fdstat_get: (fd, ptr) => {
        const entry = fdOf(fd);
        if (!entry) return E.BADF;
        const v = mem();
        v.setUint8(ptr, entry.node ? (entry.node.isDir ? FILETYPE.DIRECTORY : FILETYPE.REGULAR_FILE) : FILETYPE.CHARACTER_DEVICE);
        v.setUint16(ptr + 2, entry.append ? FD_APPEND : 0, true);
        v.setBigUint64(ptr + 8, 0xffffffffffffffffn, true);
        v.setBigUint64(ptr + 16, 0xffffffffffffffffn, true);
        return E.SUCCESS;
      },
      fd_fdstat_set_flags: (fd) => (this.fds.has(fd) ? E.SUCCESS : E.BADF),
      fd_filestat_get: (fd, ptr) => { const entry = fdOf(fd); return entry ? filestat(ptr, entry.node) : E.BADF; },
      fd_filestat_set_size: (fd, size) => {
        const entry = fdOf(fd);
        if (!entry?.node || entry.node.isDir) return E.BADF;
        entry.node.ensure(Number(size));
        entry.node.size = Number(size);
        return E.SUCCESS;
      },
      fd_filestat_set_times: () => E.SUCCESS,
      fd_prestat_get: (fd, ptr) => {
        const entry = fdOf(fd);
        if (!entry?.preopen) return E.BADF;
        mem().setUint8(ptr, 0);
        mem().setUint32(ptr + 4, encoder.encode(entry.path).length, true);
        return E.SUCCESS;
      },
      fd_prestat_dir_name: (fd, ptr, len) => {
        const entry = fdOf(fd);
        if (!entry?.preopen) return E.BADF;
        u8().set(encoder.encode(entry.path).subarray(0, len), ptr);
        return E.SUCCESS;
      },
      fd_read: (fd, iovsPtr, count, nreadPtr) => {
        const entry = fdOf(fd);
        if (!entry) return E.BADF;
        const n = entry.node && !entry.node.isDir ? read(entry, iovs(iovsPtr, count)) : 0;
        mem().setUint32(nreadPtr, n, true);
        return E.SUCCESS;
      },
      fd_pread: (fd, iovsPtr, count, offset, nreadPtr) => {
        const entry = fdOf(fd);
        if (!entry?.node || entry.node.isDir) return E.BADF;
        mem().setUint32(nreadPtr, read(entry, iovs(iovsPtr, count), Number(offset)), true);
        return E.SUCCESS;
      },
      fd_write: (fd, iovsPtr, count, nwrittenPtr) => {
        const entry = fdOf(fd);
        if (!entry) return E.BADF;
        let total = 0;
        for (const { buf, len } of iovs(iovsPtr, count)) {
          const bytes = u8().slice(buf, buf + len);
          if (entry.stream === 1 || entry.stream === 2) flush(entry.stream, bytes);
          else if (entry.node && !entry.node.isDir) {
            const node = entry.node;
            const pos = entry.append ? node.size : entry.pos ?? 0;
            node.ensure(pos + len);
            node.data.set(bytes, pos);
            node.size = Math.max(node.size, pos + len);
            entry.pos = pos + len;
          }
          total += len;
        }
        mem().setUint32(nwrittenPtr, total, true);
        return E.SUCCESS;
      },
      fd_seek: (fd, offset, whence, newPtr) => {
        const entry = fdOf(fd);
        if (!entry?.node) return E.BADF;
        const base = whence === 0 ? 0 : whence === 1 ? entry.pos ?? 0 : entry.node.size;
        const pos = base + Number(offset);
        if (pos < 0) return E.INVAL;
        entry.pos = pos;
        mem().setBigUint64(newPtr, BigInt(pos), true);
        return E.SUCCESS;
      },
      fd_tell: (fd, ptr) => { const entry = fdOf(fd); if (!entry) return E.BADF; mem().setBigUint64(ptr, BigInt(entry.pos ?? 0), true); return E.SUCCESS; },
      fd_sync: () => E.SUCCESS,
      fd_readdir: (fd, buf, len, cookie, usedPtr) => {
        const entry = fdOf(fd);
        if (!entry?.node?.isDir) return E.NOTDIR;
        const names = [...entry.node.dir.keys()];
        let used = 0;
        for (let i = Number(cookie); i < names.length; i++) {
          const name = encoder.encode(names[i]);
          const child = entry.node.dir.get(names[i]);
          const record = new Uint8Array(24 + name.length);
          const v = new DataView(record.buffer);
          v.setBigUint64(0, BigInt(i + 1), true);
          v.setBigUint64(8, BigInt(child.ino), true);
          v.setUint32(16, name.length, true);
          v.setUint8(20, child.isDir ? FILETYPE.DIRECTORY : FILETYPE.REGULAR_FILE);
          record.set(name, 24);
          const n = Math.min(record.length, len - used);
          u8().set(record.subarray(0, n), buf + used);
          used += n;
          if (used >= len) break;
        }
        mem().setUint32(usedPtr, used, true);
        return E.SUCCESS;
      },
      path_create_directory: (fd, ptr, len) => {
        const base = fdOf(fd)?.node;
        if (!base) return E.BADF;
        const { parent, name } = this.parentAndName(base, str(ptr, len));
        if (!parent?.isDir) return E.NOENT;
        if (parent.dir.has(name)) return E.EXIST;
        parent.dir.set(name, new Node(true));
        return E.SUCCESS;
      },
      path_filestat_get: (fd, _flags, ptr, len, statPtr) => {
        const base = fdOf(fd)?.node;
        if (!base) return E.BADF;
        const node = this.lookup(base, str(ptr, len));
        return node ? filestat(statPtr, node) : E.NOENT;
      },
      path_filestat_set_times: () => E.SUCCESS,
      path_link: () => E.NOSYS,
      path_readlink: () => E.INVAL,
      path_symlink: () => E.NOSYS,
      path_rename: () => E.NOSYS,
      path_open: (fd, _dirflags, ptr, len, oflags, _rb, _ri, fdflags, fdPtr) => {
        const base = fdOf(fd)?.node;
        if (!base) return E.BADF;
        const path = str(ptr, len);
        let node = this.lookup(base, path) ?? this.localized(base, path);
        if (node && (oflags & O.EXCL) && (oflags & O.CREAT)) return E.EXIST;
        if (!node) {
          if (!(oflags & O.CREAT)) return E.NOENT;
          const { parent, name } = this.parentAndName(base, path);
          if (!parent?.isDir) return E.NOENT;
          node = new Node(false);
          parent.dir.set(name, node);
        }
        if ((oflags & O.DIRECTORY) && !node.isDir) return E.NOTDIR;
        if ((oflags & O.TRUNC) && !node.isDir) node.size = 0;
        const out = this.nextFd++;
        this.fds.set(out, { node, pos: 0, append: (fdflags & FD_APPEND) !== 0 });
        mem().setUint32(fdPtr, out, true);
        return E.SUCCESS;
      },
      path_remove_directory: (fd, ptr, len) => {
        const base = fdOf(fd)?.node;
        const { parent, name } = this.parentAndName(base, str(ptr, len));
        const node = parent?.dir?.get(name);
        if (!node) return E.NOENT;
        if (!node.isDir) return E.NOTDIR;
        if (node.dir.size) return E.NOTEMPTY;
        parent.dir.delete(name);
        return E.SUCCESS;
      },
      path_unlink_file: (fd, ptr, len) => {
        const base = fdOf(fd)?.node;
        const { parent, name } = this.parentAndName(base, str(ptr, len));
        const node = parent?.dir?.get(name);
        if (!node) return E.NOENT;
        if (node.isDir) return E.ISDIR;
        parent.dir.delete(name);
        return E.SUCCESS;
      },
    };
  }
}
