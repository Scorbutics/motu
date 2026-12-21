import { nativeElement } from '@motujs/native-islands';

// The lab's SF Symbol probe (../LabProbes/Sources/SymbolProbe.swift), not a sample: each symbol the
// samples draw, at the font and scale they draw it at, over colour fills whose frames the oracle
// reports, so its measured box and baseline can be what OpenSwiftUI on Linux lays the symbol out at.
export const element = nativeElement({
  tag: 'x-symbol-probe',
  platform: 'ios',
  target: 'LabProbes.SymbolProbe',
  contract: { input: [], output: {} },
});
