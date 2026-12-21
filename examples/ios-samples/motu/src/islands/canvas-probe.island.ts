import { nativeElement } from '@motujs/native-islands';

// The lab's canvas probe (../LabProbes/Sources/CanvasProbe.swift), not a sample: canvases filling,
// stroking, transforming, fading and clipping, each over a fill of its own frame, so where and how
// each drawing lands can be told from the frame's pixels.
export const element = nativeElement({
  tag: 'x-canvas-probe',
  platform: 'ios',
  target: 'LabProbes.CanvasProbe',
  contract: { input: [], output: {} },
});
