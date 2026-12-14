/** The settings screen's region state. */
export interface SettingsRegion {
  /** The step chosen so far. PRODUCED by `picker` (its `step` output). */
  step: number;
}

/** Keys an island writes; the page may not assign them. */
export type ProducedSettingsKeys = 'step';
