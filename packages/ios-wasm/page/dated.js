// Dates counted from the day a page is opened, so sample data never grows old. In a file staged with --dated, `{{m at}}` is a
// moment of the month `m` months from this one: `at` is 0 for its start, 1 for its end, and of this month, for now: what it holds
// is never yet to come.

/** @param {string} text @param {Date} now */
export function dated(text, now = new Date()) {
  const start = (m) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + m, 1);
  return text.replace(/\{\{(-?\d+) ([\d.]+)\}\}/g, (_, m, at) => {
    const from = start(+m), to = +m === 0 ? now.getTime() : start(+m + 1) - 1000;
    return new Date(from + (to - from) * +at).toISOString().replace(/\.\d+Z$/, 'Z');
  });
}
