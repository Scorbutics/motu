// SURVEY of the inspection screen (InspectionActivity, examples/android-legacy/app/src/main/java/com/example/inspect/InspectionActivity.java):
//
//   region     the whole screen: InspectionActivity's content — R.layout.activity_inspection, whose  stated (the app)
//              five empty FrameLayouts the Activity fills with Fragments.
//   site       SiteInfoFragment — SHOWS the site (name, address, reference, last inspection).        stated
//   checkin    CheckInFragment — ACTS (Check in) and SHOWS where the check-in stands.                 stated
//   checklist  ChecklistFragment — ACTS (ticks, notes) and SHOWS its progress.                        stated
//   tilt       TiltFragment — SHOWS the panel's tilt against the site's expected one.                 stated
//   photos     PhotosFragment — ACTS (Take photo) and SHOWS the photos taken.                         stated
//   host       activity_inspection.xml — the battery banner, the scrolling column and SUBMIT REPORT.  stated
//              Submit is the Activity's own Button, wired in onCreate: no component of its own to
//              name, so it stays with the layout (the app screen drives it, share sheet and all).
//   name, address, reference, lastInspected, expected
//              HOST-FED: the site InspectionActivity reads from InspectionDbHelper by EXTRA_SITE_ID.   stated
//   checklist  HOST-FED: the office's form, res/raw/checklist.json.                                    stated
//   angle      HOST-FED: InspectionActivity's accelerometer listener calls TiltFragment.setAngle.      stated
//   checkInStatus, checkedIn
//              HOST-FED: InspectionActivity asks for the location on `check-in` and says how it went.  stated
//   outputs    check-in, item-checked, notes-changed, take-photo: each reaches the Activity through   stated
//              the listener it sets in onAttachFragment; none writes a region key.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { InspectionRegion, ProducedInspectionKeys } from './inspection.region';

export const inspectionArchipelago = archipelago<InspectionRegion, ElementTypes, ProducedInspectionKeys>()(
  {
    id: 'inspection',
    // The app's own layout, res/layout/activity_inspection.xml: its places are the FrameLayouts it leaves empty.
    root: nativeRoot({ platform: 'android', target: 'com.example.inspect:layout/activity_inspection' }),
    slots: { site_info: 'site', check_in: 'checkin', checklist: 'checklist', tilt: 'tilt', photos: 'photos' },
    islands: [
      { slot: 'site', element: 'x-site-info', bind: ['name', 'address', 'reference', 'lastInspected'] },
      { slot: 'checkin', element: 'x-check-in', bind: [{ status: 'checkInStatus' }, 'checkedIn'] },
      { slot: 'checklist', element: 'x-checklist', bind: [{ items: 'checklist' }] },
      { slot: 'tilt', element: 'x-tilt', bind: ['expected', 'angle'] },
      { slot: 'photos', element: 'x-photos' },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
