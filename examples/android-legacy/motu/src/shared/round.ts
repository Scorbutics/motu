// The app's own data. Today's round is what InspectionDbHelper seeds a first launch with
// (app/src/main/res/raw/todays_round.json, one row per site, in its column names); the checklist is the
// office's form InspectionActivity hands ChecklistFragment (app/src/main/res/raw/checklist.json).
// Evidence and the lagoon's seeds take their data from these files, so a preview shows exactly what
// the app ships.
import round from '../../../app/src/main/res/raw/todays_round.json';
import form from '../../../app/src/main/res/raw/checklist.json';

/** A row of the `sites` table, as todays_round.json spells it (Site.java reads these columns). */
export type SiteRow = (typeof round)[number];

export const sites: SiteRow[] = round;
export const checklist: string[] = form;

/**
 * What InspectionActivity hands SiteInfoFragment.newInstance(name, address, reference, lastInspected)
 * and TiltFragment.newInstance(expectedTilt) for a site.
 */
export function inspectionOf(site: SiteRow) {
  return {
    name: site.name,
    address: site.address,
    reference: site.reference,
    lastInspected: site.last_inspected,
    expected: site.expected_tilt,
  };
}
