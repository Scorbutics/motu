// The product's screen, following the steps of `motu lab open` without losing its place (docs/17-lab.md, "The
// product's own screen"). Runs in a page the PRODUCT's origin serves, for the lab alone: it holds the real screen in a
// frame it may read, and after a step loads the next one unseen, gives it the scroll of the last, then swaps them.
//
// It asks its own address for `{ at, storage }`, with `accept: application/json`: where the screen is now, and what to
// put in localStorage first (a session). `motu_lab_screen.cjs` answers that for a Node server.
(() => {
  const FULL = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff';
  /** How long a screen must stop changing to be drawn, and how long it is waited for: one that shows work under way never stops. */
  const STILL_MS = 600, MOST_MS = 3000;
  document.body.style.margin = '0';
  let shown = null, coming = null;

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const placeOf = ({ contentWindow: { location: l } }) => l.pathname + l.search;
  /** Same tag and classes: what finds a scrolled part again in a page drawn anew. */
  const alike = (doc, tag, cls) => [...doc.getElementsByTagName(tag)].filter((e) => (e.getAttribute('class') ?? '') === cls);
  function scrollOf({ contentDocument: doc }) {
    const root = doc.scrollingElement;
    return { top: root.scrollTop, left: root.scrollLeft,
      parts: [...doc.body.querySelectorAll('*')].filter((e) => e !== root && (e.scrollTop || e.scrollLeft)).map((e) => {
        const cls = e.getAttribute('class') ?? '';
        return { tag: e.localName, cls, nth: alike(doc, e.localName, cls).indexOf(e), top: e.scrollTop, left: e.scrollLeft };
      }) };
  }
  function scrollLike({ contentDocument: doc }, { top, left, parts }) {
    doc.scrollingElement.scrollTo({ top, left, behavior: 'instant' });
    for (const p of parts) alike(doc, p.tag, p.cls)[p.nth]?.scrollTo({ top: p.top, left: p.left, behavior: 'instant' });
  }
  async function drawn(frame) {
    let changed = Date.now();
    const end = changed + MOST_MS;
    new frame.contentWindow.MutationObserver(() => { changed = Date.now(); }).observe(frame.contentDocument, { childList: true, subtree: true, characterData: true });
    while (Date.now() < end && Date.now() - changed < STILL_MS) await wait(50);
  }

  let asked = 0;
  async function show() {
    const mine = ++asked;
    const said = await fetch(location.href, { headers: { accept: 'application/json' } });
    if (!said.ok) return;
    const { at, storage = {} } = await said.json();
    if (mine !== asked) return; // a later step took over
    for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
    if (!shown) { shown = coming; coming = null; } // it was in sight already
    coming?.remove();
    const frame = coming = document.createElement('iframe');
    // The first one hides nothing: better seen being drawn than not at all.
    frame.style = shown ? `${FULL};visibility:hidden` : FULL;
    frame.src = at;
    const loaded = new Promise((r) => { frame.onload = r; });
    document.body.append(frame);
    await loaded;
    if (mine === asked) await drawn(frame);
    if (mine !== asked) return;
    if (shown && placeOf(shown) === placeOf(frame)) scrollLike(frame, scrollOf(shown));
    frame.style.visibility = 'visible';
    shown?.remove();
    shown = frame;
    coming = null;
    document.title = frame.contentDocument.title;
  }

  addEventListener('message', (e) => {
    if (e.data?.motu !== 'lab-step' || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(e.origin)) return;
    // Entering a state may lead to another address: the lab's page opens that one itself.
    if (new URL(e.data.address).pathname !== location.pathname) return;
    history.replaceState(null, '', e.data.address);
    e.source.postMessage({ motu: 'lab-shown' }, e.origin);
    show();
  });
  show();
})();
