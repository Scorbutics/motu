import { nativeElement } from '@motujs/native-islands';

// The lab's style probe (../LabProbes/Sources/StyleProbe.swift), not a sample: the styling calls apps make most: foreground colours, fills, corner radii, overlays, shadows, fixed sizes, wrapped-text alignment, the footnote style.
// Counted among the most used APIs in open-source apps (oracle/coverage/weights.json).
export const element = nativeElement({
  tag: 'x-style-probe',
  platform: 'ios',
  target: 'LabProbes.StyleProbe',
  contract: { input: [], output: {} },
});
