/** The counter screen's region state. */
export interface CounterRegion {
  /** How many the counter has reached. PRODUCED by `controls` (its `increment` output). */
  count: number;
  /** What a tap adds. HOST-FED: MainActivity takes it from Settings' result. */
  step: number;
}

/** Keys an island writes; the page may not assign them. */
export type ProducedCounterKeys = 'count';
