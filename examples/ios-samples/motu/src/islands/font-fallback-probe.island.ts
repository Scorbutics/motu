import { nativeElement } from '@motujs/native-islands';

// The lab's font-fallback probe (../LabProbes/Sources/FontFallbackProbe.swift), not a sample: text in a
// custom font the app lacks beside the system font at the same size, over colour fills, so the
// font the platform falls back to can be told by its widths and heights.
export const element = nativeElement({
  tag: 'x-font-fallback-probe',
  platform: 'ios',
  target: 'LabProbes.FontFallbackProbe',
  contract: { input: [], output: {} },
});
