// An in-process pair of line channels — the product's end and motu's end of one wire, with nothing
// between them. Used by the protocol's own tests and by any adapter living in the same process as the
// runner (the web lagoon's page talks to the CLI through Playwright, not through this).

export function channelPair() {
  const make = () => ({ lines: [], closes: [], other: null, open: true });
  const a = make();
  const b = make();
  a.other = b;
  b.other = a;
  const end = (me) => ({
    send(line) {
      if (!me.open) throw new Error('channel closed');
      // Asynchronous, as every real wire is: an adapter that only works when answers arrive in the
      // same tick as the request would pass here and fail on a socket.
      setTimeout(() => { if (me.other.open) for (const cb of me.other.lines) cb(line); }, 0);
    },
    onLine(cb) { me.lines.push(cb); },
    onClose(cb) { me.closes.push(cb); },
    close() {
      for (const side of [me, me.other]) {
        if (!side.open) continue;
        side.open = false;
        for (const cb of side.closes) cb('closed');
      }
    },
  });
  return [end(a), end(b)];
}
