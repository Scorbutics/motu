// The page of a product's lab (docs/17-lab.md), the same wherever it is served: by `motu lab open` on the
// computer the product runs on, or by the lagoon host at a tethered address. It asks two things of whoever
// served it: GET `<at>view`, and POST `<at>act`.
import { readFileSync } from 'node:fs';

const PAGE = new URL('./lab.html', import.meta.url);

/** What a server sends with it: nothing from elsewhere runs in it, and nobody frames it. */
export const LAB_HEADERS = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/**
 * @param {object} o
 * @param {string} o.at       the path the two requests are under, ending in `/`
 * @param {string} o.secret   sent back with each, as `x-motu-lab`
 * @param {number} [o.until]  when it ends, for a page reached through a lagoon host
 */
export const labPage = ({ at, secret, until = null }) =>
  readFileSync(PAGE, 'utf8').replace('__MOTU_LAB__', () => JSON.stringify({ at, secret, until }).replace(/</g, '\\u003c'));
