// THE LAB panel beside a native app's screen: the app's own lab (docs/17-lab.md) as the app declares it —
// its states, actions and facts — with each one entered, fired or read LIVE on this page's app, and what is
// WIRED: each verb the project's recipes rely on (how a snapshot is reached, `motu renderer reach`) beside
// what the running app declares, so a verb a recipe uses and the app does not serve is in plain sight.
// The page asks the app's lab through its renderer (NRP `lab`), never a second connection; the recipes
// come from the renderer hub, which reads them in the app's project (`/__hub/recipes`).

/** What the panel sends: a lab request (`describe`, `enter`, `fire`, `read`), answered by the app's lab. */
export type LabAsk = (request: Record<string, unknown>) => Promise<LabAnswer>;
export type LabAnswer = { ok: true; value?: unknown; manifest?: unknown } | { ok: false; error: { code?: string; message: string } };

/** A recipe as the hub gives it: the verbs it relies on, never their params. */
export interface LabRecipe { name: string; from: string | null; uses: { kind: 'state' | 'action' | 'fact'; name: string }[] }

type Kind = 'state' | 'action' | 'fact';
interface Verb { kind: Kind; name: string; params: Record<string, unknown>; type?: unknown }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A manifest's table — `{name: {params|type}}` or a list of `{name, …}` — as verbs. */
function verbsOf(kind: Kind, table: unknown): Verb[] {
  if (!table) return [];
  const entries: [string, Record<string, unknown>][] = Array.isArray(table)
    ? table.map((d) => [String((d as { name: string }).name), d as Record<string, unknown>])
    : Object.entries(table as Record<string, Record<string, unknown>>);
  return entries.map(([name, d]) => ({ kind, name, params: (d?.params as Record<string, unknown>) ?? {}, type: d?.type }));
}

/** A declared type as a person reads it: `string?`, `list of string`, `one of a | b`. */
const typeText = (t: unknown): string => {
  if (typeof t === 'string') return t;
  if (Array.isArray(t)) return `one of ${t.map(String).join(' | ')}`;
  if (t && typeof t === 'object') {
    const o = t as Record<string, unknown>;
    if ('list' in o) return `list of ${typeText(o.list)}`;
    if ('optional' in o) return `${typeText(o.optional)}?`;
    if ('record' in o) return `{${Object.entries(o.record as object).map(([k, v]) => `${k}: ${typeText(v)}`).join(', ')}}`;
    return `{${Object.entries(o).map(([k, v]) => `${k}: ${typeText(v)}`).join(', ')}}`;
  }
  return String(t);
};
const optional = (t: unknown) => (typeof t === 'string' && t.endsWith('?')) || (!!t && typeof t === 'object' && 'optional' in (t as object));

export class LabPanel {
  readonly el: HTMLElement;
  #body: HTMLElement;
  #status: HTMLElement;
  #values = new Map<string, HTMLElement>();
  #verbs: Verb[] = [];
  #recipes: LabRecipe[] | null = null;
  #recipesNote = '';

  constructor(private ask: LabAsk, private recipes: () => Promise<LabRecipe[] | { error: string } | null>, private after: () => void) {
    const root = el('div', 'lab');
    const head = el('div', 'lab-head');
    this.#status = el('p', 'lab-status', 'Not read yet.');
    const again = el('button', 'dev-btn', 'Read again');
    again.type = 'button';
    again.title = 'Ask the app\'s lab what it declares, and the project what its recipes use';
    again.addEventListener('click', () => void this.load());
    head.append(this.#status, again);
    this.#body = el('div', 'lab-body');
    root.append(head, this.#body);
    this.el = root;
  }

  /** Asks the app what it declares (describe) and the hub what the recipes use, then draws both. */
  async load(): Promise<void> {
    this.#status.textContent = 'Asking the app…';
    const [described, recipes] = await Promise.all([this.ask({ verb: 'describe' }), this.recipes().catch((e: Error) => ({ error: e.message }))]);
    if (recipes && 'error' in recipes) { this.#recipes = null; this.#recipesNote = `The project's recipes could not be read: ${recipes.error}`; }
    else { this.#recipes = recipes; this.#recipesNote = recipes ? '' : 'No renderer hub answers for this app: its recipes are not known here.'; }
    if (!described.ok) {
      this.#verbs = [];
      this.#status.textContent = described.error.message;
      this.#status.dataset.kind = 'absent';
      this.#draw();
      return;
    }
    const m = (described.manifest ?? {}) as Record<string, unknown>;
    this.#verbs = [...verbsOf('state', m.states), ...verbsOf('action', m.actions), ...verbsOf('fact', m.facts)];
    const n = (k: Kind) => this.#verbs.filter((v) => v.kind === k).length;
    this.#status.textContent = `The app's lab "${String(m.product ?? '?')}": ${n('state')} state${n('state') === 1 ? '' : 's'}, ${n('action')} action${n('action') === 1 ? '' : 's'}, ${n('fact')} fact${n('fact') === 1 ? '' : 's'}.`;
    delete this.#status.dataset.kind;
    this.#draw();
  }

  #usedBy(kind: Kind, name: string): string[] {
    return (this.#recipes ?? []).filter((r) => r.uses.some((u) => u.kind === kind && u.name === name)).map((r) => r.name);
  }

  #draw() {
    this.#values.clear();
    const body = this.#body;
    body.replaceChildren();
    const declared = new Set(this.#verbs.map((v) => `${v.kind} ${v.name}`));
    // NOT WIRED first: what a recipe relies on and the running app does not declare.
    if (this.#recipes && this.#verbs.length) {
      const missing = new Map<string, string[]>();
      for (const r of this.#recipes) for (const u of r.uses) {
        const k = `${u.kind} ${u.name}`;
        if (!declared.has(k)) missing.set(k, [...(missing.get(k) ?? []), r.name]);
      }
      if (missing.size) {
        const sec = this.#section('Not wired', 'Used by a recipe, not declared by the app\'s lab: the recipe cannot run.');
        sec.dataset.kind = 'missing';
        for (const [k, by] of missing) {
          const row = el('div', 'lab-row');
          row.append(el('code', 'lab-name', k), el('span', 'lab-used', `used by ${by.join(', ')}`));
          sec.append(row);
        }
      }
    }
    if (this.#recipes) {
      const sec = this.#section('Recipes', 'How each snapshot is reached from its parent (motu renderer reach).');
      if (!this.#recipes.length) sec.append(el('p', 'dev-witness', 'None declared: no snapshot is proved reachable.'));
      for (const r of this.#recipes) {
        const broken = this.#verbs.length ? r.uses.filter((u) => !declared.has(`${u.kind} ${u.name}`)) : [];
        const row = el('div', 'lab-row');
        const mark = el('span', 'lab-mark', !this.#verbs.length ? '?' : broken.length ? '✗' : '✓');
        mark.dataset.ok = String(!!this.#verbs.length && !broken.length);
        row.append(mark, el('strong', 'lab-name', r.name), el('span', 'lab-used', `${r.from ? `from ${r.from}` : 'from a fresh install'} · ${r.uses.filter((u) => u.kind !== 'fact').map((u) => u.name).join(' → ')}`));
        sec.append(row);
      }
    } else if (this.#recipesNote) body.append(el('p', 'dev-witness', this.#recipesNote));
    if (!this.#verbs.length) return;
    for (const [kind, title, note] of [
      ['state', 'States', 'The states the app\'s lab can put it in (a snapshot\'s state is reached by its recipe, above). Enter one to put the app there.'],
      ['action', 'Actions', 'Fire one on the app as it is now.'],
      ['fact', 'Facts', 'What the app reports, read from its own code.'],
    ] as [Kind, string, string][]) {
      const verbs = this.#verbs.filter((v) => v.kind === kind);
      if (!verbs.length) continue;
      const sec = this.#section(title, note);
      if (kind === 'fact') {
        const all = el('button', 'dev-btn', 'Read all');
        all.type = 'button';
        all.addEventListener('click', () => void this.#readAll());
        sec.querySelector('.dev-h')?.append(' ', all);
      }
      for (const v of verbs) sec.append(this.#verbRow(v));
    }
  }

  #section(title: string, note: string): HTMLElement {
    const s = el('section', 'dev-sec');
    s.append(el('h3', 'dev-h', title), el('p', 'dev-witness', note));
    this.#body.append(s);
    return s;
  }

  #verbRow(v: Verb): HTMLElement {
    const row = el('div', 'lab-verb');
    row.dataset.verb = `${v.kind} ${v.name}`;
    const line = el('div', 'lab-row');
    line.append(el('code', 'lab-name', v.name));
    if (v.kind === 'fact') line.append(el('span', 'lab-type', typeText(v.type)));
    const used = this.#usedBy(v.kind, v.name);
    row.append(line);
    if (used.length) row.append(el('span', 'lab-used', `used by ${used.join(', ')}`));
    const inputs = new Map<string, () => unknown>();
    const params = Object.entries(v.params);
    if (params.length) {
      const form = el('div', 'lab-params');
      for (const [p, t] of params) {
        const label = el('label', 'dev-perm');
        label.append(el('span', 'dev-perm-name', `${p}${optional(t) ? '' : ' *'} · ${typeText(t)}`));
        const choices = Array.isArray(t) ? t : t && typeof t === 'object' && Array.isArray((t as { optional?: unknown }).optional) ? (t as { optional: unknown[] }).optional : null;
        if (choices || typeof t === 'string' && /^bool\??$/.test(t)) {
          const sel = el('select');
          for (const c of [...(optional(t) ? [''] : []), ...(choices ?? ['true', 'false'])]) {
            const o = el('option', undefined, c === '' ? '(none)' : String(c));
            o.value = String(c);
            sel.append(o);
          }
          inputs.set(p, () => (sel.value === '' ? undefined : choices ? choices.find((c) => String(c) === sel.value) : sel.value === 'true'));
          label.append(sel);
        } else {
          const input = el('input', 'dev-text');
          input.type = typeof t === 'string' && /^(int|number)\??$/.test(t) ? 'number' : 'text';
          if (typeof t !== 'string') input.placeholder = 'JSON';
          inputs.set(p, () => {
            if (input.value === '') return undefined;
            if (input.type === 'number') return Number(input.value);
            if (typeof t !== 'string') { try { return JSON.parse(input.value); } catch { return input.value; } }
            return input.value;
          });
          label.append(input);
        }
        form.append(label);
      }
      row.append(form);
    }
    const out = el('pre', 'lab-out');
    out.hidden = true;
    const go = el('button', 'dev-btn', v.kind === 'state' ? 'Enter' : v.kind === 'action' ? 'Fire' : 'Read');
    go.type = 'button';
    go.addEventListener('click', async () => {
      const values: Record<string, unknown> = {};
      for (const [p, read] of inputs) { const x = read(); if (x !== undefined) values[p] = x; }
      go.disabled = true;
      try {
        const answer = await this.ask(v.kind === 'state' ? { verb: 'enter', state: v.name, params: values }
          : v.kind === 'action' ? { verb: 'fire', action: v.name, params: values } : { verb: 'read', fact: v.name });
        this.#show(out, answer, v.kind === 'fact');
        if (v.kind !== 'fact') this.after();
      } finally { go.disabled = false; }
    });
    line.append(go);
    row.append(out);
    if (v.kind === 'fact') this.#values.set(v.name, out);
    return row;
  }

  #show(out: HTMLElement, answer: LabAnswer, value: boolean) {
    out.hidden = false;
    if (!answer.ok) {
      out.dataset.kind = 'refused';
      out.textContent = answer.error.message;
      return;
    }
    delete out.dataset.kind;
    out.textContent = value ? JSON.stringify(answer.value, null, 1) : 'done';
  }

  async #readAll() {
    for (const [name, out] of this.#values) this.#show(out, await this.ask({ verb: 'read', fact: name }), true);
  }
}

export const LAB_CSS = `
.lab { display: grid; gap: 10px; }
.lab-head { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.lab-status { margin: 0; font-size: 12px; color: #c9d1d9; }
.lab-status[data-kind="absent"] { color: #f59e0b; }
.lab-body { display: grid; gap: 10px; }
.lab-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12px; }
.lab-verb > .lab-row > .dev-btn { margin-left: auto; }
.lab .dev-btn { white-space: nowrap; }
.lab select, .lab input { font: 11px system-ui, sans-serif; background: #161b22; color: #e6e8eb; border: 1px solid #30363d; border-radius: 6px; color-scheme: dark; }
.lab-name { color: #e6e8eb; }
.lab-type, .lab-used { color: #8b949e; font-size: 11px; }
.lab-mark { font-weight: 700; color: #f59e0b; }
.lab-mark[data-ok="true"] { color: #3fb950; }
.lab-mark[data-ok="false"] { color: #f85149; }
.dev-sec[data-kind="missing"] { outline: 1px solid #f85149; }
.lab-verb { display: grid; gap: 4px; padding: 4px 0; border-top: 1px solid #21262d; }
.lab-params { display: grid; gap: 4px; }
.lab-out { margin: 0; padding: 4px 6px; border-radius: 6px; background: #161b22; color: #e6e8eb; font: 11px ui-monospace, monospace; white-space: pre-wrap; max-height: 160px; overflow: auto; }
.lab-out[data-kind="refused"] { color: #f59e0b; }
.lab-out[hidden] { display: none; }
`;
