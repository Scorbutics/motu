import { nativeElement } from '@motujs/native-islands';

// The lab's colour-name probe (../LabProbes/Sources/ColorNameProbe.swift), not a sample: a colour picker
// per colour of a hue, saturation and brightness grid, whose accessibility values are the platform's
// names for those colours.
export const element = nativeElement({
  tag: 'x-color-name-probe',
  platform: 'ios',
  target: 'LabProbes.ColorNameProbe',
  contract: { input: [], output: {} },
});
