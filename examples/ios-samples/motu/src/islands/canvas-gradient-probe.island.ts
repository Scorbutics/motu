import { nativeElement } from '@motujs/native-islands';

// The lab's canvas gradient probe (../LabProbes/Sources/CanvasGradientProbe.swift), not a sample:
// canvases filling and stroking with linear, radial and conic gradients, under transforms and at an
// opacity, each over a fill of its own frame, so where each gradient lands can be told from the
// frame's pixels.
export const element = nativeElement({
  tag: 'x-canvas-gradient-probe',
  platform: 'ios',
  target: 'LabProbes.CanvasGradientProbe',
  contract: { input: [], output: {} },
});
