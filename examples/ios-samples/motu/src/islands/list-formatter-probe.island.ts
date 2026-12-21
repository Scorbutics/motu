import { nativeElement } from '@motujs/native-islands';

// The lab's list-formatter probe (../LabProbes/Sources/ListFormatterProbe.swift), not a sample:
// ListFormatter joining zero to four names in five locales, as text.
export const element = nativeElement({
  tag: 'x-list-formatter-probe',
  platform: 'ios',
  target: 'LabProbes.ListFormatterProbe',
  contract: { input: [], output: {} },
});
