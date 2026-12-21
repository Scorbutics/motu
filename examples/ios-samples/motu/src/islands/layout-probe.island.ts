import { nativeElement } from '@motujs/native-islands';

// The lab's layout probe (../LabProbes/Sources/LayoutProbe.swift), not a sample: padding on chosen and all edges, stack layouts as values, a custom Layout, empty insets.
// Counted among the most used APIs in open-source apps (oracle/coverage/weights.json).
export const element = nativeElement({
  tag: 'x-layout-probe',
  platform: 'ios',
  target: 'LabProbes.LayoutProbe',
  contract: { input: [], output: {} },
});
