import { nativeElement } from '@motujs/native-islands';

// The lab's SF Symbol phase probe (../LabProbes/Sources/SymbolPhaseProbe.swift), not a sample:
// SymbolProbe's symbols at evenly spread fractions of a pixel, so the oracle's snapped frames average
// back to the size before snapping (../../symbols/measure.mjs).
export const element = nativeElement({
  tag: 'x-symbol-phase-probe',
  platform: 'ios',
  target: 'LabProbes.SymbolPhaseProbe',
  contract: { input: [], output: {} },
});
