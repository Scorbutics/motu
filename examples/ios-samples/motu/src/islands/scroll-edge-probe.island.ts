import { nativeElement } from '@motujs/native-islands';

// The lab's scroll-edge probe (../LabProbes/Sources/ScrollEdgeProbe.swift), not a sample: a scroll view between a navigation bar and the window's bottom.
export const element = nativeElement({
  tag: 'x-scroll-edge-probe',
  platform: 'ios',
  target: 'LabProbes.ScrollEdgeProbe',
  contract: { input: [{ name: 'scrolled', default: false }], output: {} },
});
