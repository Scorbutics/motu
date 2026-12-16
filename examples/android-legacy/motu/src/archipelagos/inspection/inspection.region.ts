/**
 * The inspection screen's region state: all of it HOST-FED by InspectionActivity — the site from
 * InspectionDbHelper, the form from res/raw/checklist.json, the reading from the accelerometer, the
 * check-in from the location it is handed. No Fragment writes a key: each one tells the Activity
 * (its listener), and the Activity hands the result back.
 */
export interface InspectionRegion {
  name: string;
  address: string;
  reference: string;
  lastInspected: string | null;
  checklist: string[];
  expected: number;
  /** The panel's tilt in degrees, once the phone lies on it (null before a reading). */
  angle: number | null;
  /** CheckInFragment.setStatus(text, warning): what the check-in says now. */
  checkInStatus: [string, boolean] | null;
  checkedIn: boolean;
}

export type ProducedInspectionKeys = never;
