import { nativeElement } from '@motujs/native-islands';

// The lab's symbol-size probe (../LabProbes/Sources/SymbolSizeProbe.swift), not a sample: the symbols apps use most, each in its box.
export const element = nativeElement({
  tag: 'x-symbol-size-probe',
  platform: 'ios',
  target: 'LabProbes.SymbolSizeProbe',
  contract: { input: [], output: {} },
});
