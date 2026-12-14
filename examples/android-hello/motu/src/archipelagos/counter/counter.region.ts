/** The counter screen's region state. */
export interface CounterRegion {
  /** How many times Add was tapped. PRODUCED by `controls` (its `increment` output). */
  count: number;
}

/** Keys an island writes; the page may not assign them. */
export type ProducedCounterKeys = 'count';
