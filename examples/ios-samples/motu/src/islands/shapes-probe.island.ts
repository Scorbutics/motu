import { nativeElement } from '@motujs/native-islands';

// The lab's shapes probe (../LabProbes/Sources/ShapesProbe.swift), not a sample: ellipses, unevenly rounded and container-relative rectangles, even-odd paths, clear fills.
// Counted among the most used APIs in open-source apps (oracle/coverage/weights.json).
export const element = nativeElement({
  tag: 'x-shapes-probe',
  platform: 'ios',
  target: 'LabProbes.ShapesProbe',
  contract: { input: [], output: {} },
});
