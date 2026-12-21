import { nativeElement } from '@motujs/native-islands';

// The lab's asset-colour probe (../LabProbes/Sources/AssetColorProbe.swift), not a sample: each colour
// set of the probe's asset catalog as a swatch, in light and in dark.
export const element = nativeElement({
  tag: 'x-asset-color-probe',
  platform: 'ios',
  target: 'LabProbes.AssetColorProbe',
  contract: { input: [], output: {} },
});
