import { nativeElement } from '@motujs/native-islands';

// The lab's section probe (../LabProbes/Sources/SectionProbe.swift), not a sample: sections outside a list, plain and default buttons, tap and long-press gestures, a spring transaction.
// Counted among the most used APIs in open-source apps (oracle/coverage/weights.json).
export const element = nativeElement({
  tag: 'x-section-probe',
  platform: 'ios',
  target: 'LabProbes.SectionProbe',
  contract: { input: [], output: {} },
});
