// ONE STEP OF A SCREEN FLOW (`src/screens/screens.evidence.ts`), played in the page: `click` what a
// person clicks, `navigate` to a path, then assert with `expectScreen` / `expectRender` / `expectLayout`,
// each given `within` seconds (default 3) — an app screen's renderer starts, and its app works, on its own
// time. The ONE implementation: the dock plays a screen's flows with it, and `motu screen verify` calls it
// in the page it drives (`__motuLagoonControl.screenStep`).

export interface ScreenStep {
  click?: string;
  navigate?: string;
  expectScreen?: string;
  expectRender?: Record<string, unknown>;
  expectLayout?: string | string[];
  within?: number;
}

export interface ScreenStepResult {
  error?: string;
  mismatches?: { key: string; expected: unknown; actual: unknown }[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runScreenStep(st: ScreenStep, openPath?: (path: string) => void): Promise<ScreenStepResult> {
  const budget = Math.max(3, Number(st.within ?? 3)) * 1000;
  const started = Date.now();
  // What a person sees includes what an element draws in its OPEN shadow root: an app screen's
  // semantics nodes (and its device's buttons) are real DOM there.
  const roots = (): (Document | ShadowRoot)[] => {
    const out: (Document | ShadowRoot)[] = [document];
    for (let i = 0; i < out.length; i++)
      for (const el of out[i]!.querySelectorAll('*')) if (el.shadowRoot) out.push(el.shadowRoot);
    return out;
  };
  const deepAll = (sel: string) => roots().flatMap((r) => [...r.querySelectorAll<HTMLElement>(sel)]);
  const deepText = (el: Element | null): string => {
    const own = (el as HTMLElement | null)?.innerText ?? '';
    const inner = el ? [el, ...el.querySelectorAll('*')].filter((x) => x.shadowRoot).map((x) => [...x.shadowRoot!.children].map((c) => deepText(c)).join(' ')).join(' ') : '';
    return `${own} ${inner}`.replace(/\s+/g, ' ').trim();
  };
  // The dock is the lagoon's, not the screen's: nothing in it answers for the app.
  const outsideChrome = (el: Element) => !el.closest('[data-motu-chrome]');
  if (st.click) {
    const name = String(st.click).trim();
    const CLICKABLE = 'button, [role="button"], a[href], [role="menuitem"], [role="tab"], [role="link"], label, summary';
    const nameOf = (el: HTMLElement) =>
      `${el.getAttribute('aria-label') ?? el.getAttribute('title') ?? ''} ${el.innerText ?? el.textContent ?? ''}`.replace(/\s+/g, ' ').trim();
    const find = () => {
      const candidates = deepAll(CLICKABLE).filter((el) => el.getClientRects().length > 0 && !(el as HTMLButtonElement).disabled && outsideChrome(el));
      const el =
        candidates.find((c) => nameOf(c) === name) ??
        candidates.filter((c) => nameOf(c).includes(name)).sort((a, b) => nameOf(a).length - nameOf(b).length)[0];
      return { el, candidates };
    };
    let found = find();
    while (!found.el && Date.now() - started < budget) {
      await sleep(250);
      found = find();
    }
    if (!found.el) {
      const available = [...new Set(found.candidates.map(nameOf).filter(Boolean))].slice(0, 12);
      return { error: `nothing clickable is named "${name}"${st.within ? ` within ${st.within}s` : ''} — clickable here: ${available.map((n) => `"${n}"`).join(', ') || '(nothing)'}` };
    }
    found.el.click();
  } else if (st.navigate) {
    if (!openPath) return { error: 'this lagoon cannot open a path (no openPath on its control)' };
    openPath(String(st.navigate));
  } else if (!st.expectScreen && !Object.keys(st.expectRender ?? {}).length && st.expectLayout == null) {
    return { error: 'a screen step must `click`, `navigate`, or assert with `expectScreen` / `expectRender` / `expectLayout`' };
  }
  if (!st.expectScreen && !Object.keys(st.expectRender ?? {}).length && st.expectLayout == null) {
    return { error: 'a screen step must assert something — `expectScreen`, `expectRender` or `expectLayout`' };
  }
  const mismatches = () => {
    const out: { key: string; expected: unknown; actual: unknown }[] = [];
    const onScreen = new URL(location.href).searchParams.get('screen');
    if (st.expectScreen && onScreen !== st.expectScreen) out.push({ key: 'screen', expected: st.expectScreen, actual: onScreen });
    for (const [slot, want] of Object.entries(st.expectRender ?? {})) {
      const els = [...document.querySelectorAll(`[data-motu-slot="${slot}"]`)];
      const seen = els.map(deepText).join(' | ');
      if (!els.length) out.push({ key: `render:${slot}`, expected: `slot "${slot}" on screen`, actual: 'no such slot is mounted' });
      else if (!seen.includes(String(want))) out.push({ key: `render:${slot}`, expected: `text containing ${JSON.stringify(want)}`, actual: seen.slice(0, 300) });
    }
    // EXPECTLAYOUT: text the screen's LAYOUT draws. For an app screen (nativeApp) that is what the APP
    // shows, its semantics nodes, not the device around it: the device's own panel (what the app did, its
    // files' paths) would otherwise answer for the app.
    for (const want of ([] as string[]).concat(st.expectLayout ?? [])) {
      const layout = document.querySelector('[data-motu-screen-layout]') ?? document.body;
      // The element in the document a node is drawn under, through every shadow root above it.
      const inDocument = (n: Node) => {
        let x: Node = n;
        while (x.getRootNode() !== document && (x.getRootNode() as ShadowRoot).host) x = (x.getRootNode() as ShadowRoot).host;
        return x;
      };
      const nodes = deepAll('[data-motu-node]').filter((n) => layout.contains(inDocument(n)));
      const seen = nodes.length ? nodes.map((n) => (n.textContent ?? '').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ') : deepText(layout);
      if (!seen.includes(String(want))) out.push({ key: 'layout', expected: `text containing ${JSON.stringify(want)}`, actual: seen.slice(0, 300) });
    }
    return out;
  };
  const until = started + budget;
  let m = mismatches();
  while (m.length && Date.now() < until) {
    await sleep(80);
    m = mismatches();
  }
  return { mismatches: m };
}
