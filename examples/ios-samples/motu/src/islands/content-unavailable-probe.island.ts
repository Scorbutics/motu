import { nativeElement } from '@motujs/native-islands';

// The lab's content-unavailable probe (../LabProbes/Sources/ContentUnavailableProbe.swift), not a
// sample: ContentUnavailableView in each of its forms, each in its own frame, so where its parts are
// set can be told form by form.
export const element = nativeElement({
  tag: 'x-content-unavailable-probe',
  platform: 'ios',
  target: 'LabProbes.ContentUnavailableProbe',
  contract: { input: [], output: {} },
});
