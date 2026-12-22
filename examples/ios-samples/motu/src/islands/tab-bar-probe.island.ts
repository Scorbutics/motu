import { nativeElement } from '@motujs/native-islands';

// The lab's tab-bar probe (../LabProbes/Sources/TabBarProbe.swift), not a sample: a tab bar with content behind it.
export const element = nativeElement({
  tag: 'x-tab-bar-probe',
  platform: 'ios',
  target: 'LabProbes.TabBarProbe',
  contract: { input: [{ name: 'scrolled', default: false }], output: {} },
});
