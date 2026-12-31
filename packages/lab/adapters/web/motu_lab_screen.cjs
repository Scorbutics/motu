// The product's screen for `motu lab open`, from a Node server (docs/17-lab.md, "The product's own screen").
// Load it in the lab's launch only (`NODE_OPTIONS=--require`, a dev server's hook): never in the application.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const SCREEN = readFileSync(join(__dirname, 'motu_lab_screen.js'), 'utf8');
/** The pages that may hold the product: its own, which `motu_lab_screen.js` runs in, and the lab's, on this computer. */
const HERE = "frame-ancestors 'self' http://127.0.0.1:* http://localhost:*";

/**
 * Answer the address a lab gives for its screen. Opened by hand, it goes on to `at`; opened by the lab's page, it stays
 * and follows the steps.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ at: string, storage?: Record<string, string> }} screen  `at`: where the screen is now, on this same origin.
 *   `storage`: what the browser's localStorage must hold to see it (a session)
 */
function answerScreen(req, res, { at, storage = {} }) {
  const say = (type, body) => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
  if (req.headers.accept === 'application/json') return say('application/json', JSON.stringify({ at, storage }));
  const js = (x) => JSON.stringify(x).replace(/</g, '\\u003c');
  // `motu-lab-beside …`: the names of the windows the lab's page opens.
  return say('text/html; charset=utf-8', `<!doctype html><meta charset="utf-8"><body><script>
if (window === top && !name.startsWith('motu-lab-beside')) {
  for (const [k, v] of Object.entries(${js(storage)})) localStorage.setItem(k, v);
  location.replace(${js(at)});
} else {
${SCREEN}
}
</script>`);
}

/** Lift the product's refusal to be framed, for the pages of this computer, from an answer not yet sent. */
function letFrame(res) {
  const { writeHead } = res;
  res.writeHead = function (status, ...rest) {
    // Headers given here rather than set before would win over those: set them, so one rule covers both.
    const given = rest.findLast((x) => x && typeof x === 'object');
    if (given && !Array.isArray(given)) {
      for (const [k, v] of Object.entries(given)) if (v !== undefined) this.setHeader(k, v);
      rest = rest.filter((x) => x !== given);
    }
    const policy = this.getHeader('content-security-policy');
    if (policy) {
      const open = (p) => String(p).replace(/frame-ancestors[^;,]*/gi, HERE);
      this.setHeader('content-security-policy', Array.isArray(policy) ? policy.map(open) : open(policy));
    }
    this.removeHeader('x-frame-options');
    return writeHead.call(this, status, ...rest);
  };
}

module.exports = { answerScreen, letFrame };
