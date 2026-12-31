// LAB EVIDENCE — flows written against a product's manifest, and the static check that holds them to it.
//
// A flow is: enter a declared state with typed params, then steps that each may `fire` a declared
// action or `advance` n steps, and `expect` what declared facts read afterwards. The product never
// sees an assertion; it reports facts and motu judges (see judge.mjs).
//
// THE STATIC CHECK is the lab's `contracts.generated.ts`: a flow naming a state, action or fact the
// product no longer declares, or passing a param of the wrong type, fails before anything runs —
// against the cached manifest, so it needs no running product.

import { check, show } from './types.mjs';
import { has } from './manifest.mjs';
import { isMatcher, unknownMatchers } from './verdict.mjs';

/** Identity with a type — the evidence file's entry point. Accepts an object keyed by flow name. */
export function defineLabFlows(flows) {
  return flows;
}

/** Flows as a list of `{ name, ...flow }`, from either the keyed or the list form. */
export function flowList(flows) {
  if (Array.isArray(flows)) return flows.map((f, i) => ({ name: f.name ?? `flow ${i + 1}`, ...f }));
  return Object.entries(flows ?? {}).map(([name, f]) => ({ name, ...f }));
}

/**
 * Every way the flows disagree with the manifest.
 * @returns {Array<{level:'error'|'warning', flow:string, step?:number, message:string}>}
 */
export function checkFlows(flows, manifest) {
  const findings = [];
  const error = (flow, step, message) => findings.push({ level: 'error', flow, ...(step ? { step } : {}), message });
  const warn = (flow, step, message) => findings.push({ level: 'warning', flow, ...(step ? { step } : {}), message });
  const names = (o) => Object.keys(o).join(', ') || '(none)';

  for (const flow of flowList(flows)) {
    const { name } = flow;
    const enter = flow.enter;
    if (!enter || typeof enter.state !== 'string') {
      error(name, 0, 'a lab flow starts by entering a declared state — `enter: { state, params }`');
    } else {
      const st = manifest.states[enter.state];
      if (!st) error(name, 0, `enters "${enter.state}", which the product does not declare (states: ${names(manifest.states)})`);
      else for (const e of check(st.$params, enter.params ?? {}, `enter.params`)) error(name, 0, `${e} — "${enter.state}" takes ${show(st.$params)}`);
    }
    for (const fact of flow.show ?? []) if (!manifest.facts[fact]) error(name, 0, `shows fact "${fact}", which the product does not report (facts: ${names(manifest.facts)})`);
    const steps = flow.steps ?? [];
    if (!steps.length) error(name, 0, 'has no steps — a flow that asserts nothing has not passed');
    let asserted = false;
    steps.forEach((step, i) => {
      const n = i + 1;
      const stimuli = ['fire', 'advance'].filter((k) => step[k] !== undefined);
      if (stimuli.length > 1) error(name, n, 'a step does one thing — `fire` or `advance`, not both');
      if (step.fire) {
        const a = manifest.actions[step.fire.action];
        if (!a) error(name, n, `fires "${step.fire.action}", which the product does not declare (actions: ${names(manifest.actions)})`);
        else for (const e of check(a.$params, step.fire.params ?? {}, 'fire.params')) error(name, n, `${e} — "${step.fire.action}" takes ${show(a.$params)}`);
      }
      if (step.advance !== undefined) {
        if (!Number.isInteger(step.advance) || step.advance < 1) error(name, n, `advance wants a positive int, got ${JSON.stringify(step.advance)}`);
        if (!has(manifest, 'advance')) warn(name, n, 'advances, and the product declares no `advance` capability — this flow will report could-not-run');
      }
      const expect = step.expect ?? {};
      for (const [fact, value] of Object.entries(expect)) {
        const f = manifest.facts[fact];
        if (!f) { error(name, n, `expects fact "${fact}", which the product does not report (facts: ${names(manifest.facts)})`); continue; }
        const unknown = unknownMatchers(value);
        if (unknown.length) { error(name, n, `expect["${fact}"]: ${unknown.join(', ')} is not a matcher (matchers: $contains, $notContains)`); continue; }
        if (isMatcher(value)) {
          // A text matcher reads TEXT: on a fact that is not a string it could never hold.
          const base = f.$type.kind === 'optional' ? f.$type.of : f.$type;
          if (!(base.kind === 'scalar' && (base.name === 'string' || base.name === 'json'))) error(name, n, `expect["${fact}"]: a text matcher on "${fact}", which is ${show(f.$type)}`);
          for (const [m, arg] of Object.entries(value)) if (typeof arg !== 'string') error(name, n, `expect["${fact}"].${m}: wants a string, got ${JSON.stringify(arg)}`);
          continue;
        }
        for (const e of check(f.$type, value, `expect["${fact}"]`)) error(name, n, `${e} — "${fact}" is ${show(f.$type)}`);
      }
      if (Object.keys(expect).length) asserted = true;
      else if (!stimuli.length) error(name, n, 'a step must `fire`, `advance`, or `expect` something');
    });
    if (steps.length && !asserted) error(name, 0, 'no step expects anything — a flow that asserts nothing has not passed');
  }
  return findings;
}
