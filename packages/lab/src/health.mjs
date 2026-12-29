// IS THE PRODUCT THERE AT ALL? A lab answers on its own socket, so it can answer while the server or the
// site it speaks for is down, and every fact would then read as the product being wrong. A product that
// has addresses of its own declares them (`endpoints`), and motu asks each one: not answering is COULD
// NOT RUN, never a contradiction.
//
// Only that something answers there, and does not say it is broken. What a page shows is not asked.

/**
 * @param {import('./index').Manifest} manifest
 * @returns {Promise<Array<{ name: string, url: string, ok: boolean, why?: string }>>}
 */
export function checkHealth(manifest, { timeoutMs = 2000 } = {}) {
  return Promise.all(Object.entries(manifest.endpoints ?? {}).map(async ([name, { url, health }]) => {
    const asked = health ?? url;
    try {
      // A redirect is an answer: a site that sends everyone to its login page is up.
      // A connection of its own: one kept from the last time belongs to a product that may have restarted since.
      const answer = await fetch(asked, { redirect: 'manual', headers: { connection: 'close' }, signal: AbortSignal.timeout(timeoutMs) });
      await answer.body?.cancel();
      return answer.status < 400 ? { name, url, ok: true } : { name, url, ok: false, why: `${asked} answered ${answer.status}` };
    } catch (e) {
      const why = e.name === 'TimeoutError' ? `no answer within ${timeoutMs}ms` : e.cause?.code ?? e.cause?.message ?? e.message;
      return { name, url, ok: false, why: `${asked}: ${why}` };
    }
  }));
}

/** The endpoints that do not answer, in one line, or null. */
export async function whyDown(manifest, opts) {
  const down = (await checkHealth(manifest, opts)).filter((e) => !e.ok);
  return down.length ? `not answering: ${down.map((e) => `${e.name} (${e.why})`).join(', ')}` : null;
}
