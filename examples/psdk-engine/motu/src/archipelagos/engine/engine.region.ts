/** The engine screen's region state: what the engine draws, HOST-FED (MainActivity's choice). */
export interface EngineRegion {
  /** engine.rb's scene: "quadrants" or "bounce". */
  scene: string;
  /** Frames a second (0: no limit). */
  rate: number;
}

export type ProducedEngineKeys = never;
