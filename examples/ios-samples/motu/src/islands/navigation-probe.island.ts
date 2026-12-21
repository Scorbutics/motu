import { nativeElement } from '@motujs/native-islands';

// The lab's navigation probe (../LabProbes/Sources/NavigationProbe.swift), not a sample: a stack whose
// link is active when it appears, so the pushed level (its bar, back button and content) is framed by
// the oracle at rest.
export const element = nativeElement({
  tag: 'x-navigation-probe',
  platform: 'ios',
  target: 'LabProbes.NavigationProbe',
  contract: { input: [], output: {} },
});
