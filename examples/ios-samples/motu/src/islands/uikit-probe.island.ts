import { nativeElement } from '@motujs/native-islands';

// The lab's UIKit probe (../LabProbes/Sources/UIKitProbe.swift), not a sample: UIKit views in SwiftUI
// through UIViewRepresentable (a label, a system image, a spinner, a box sized by sizeThatFits).
export const element = nativeElement({
  tag: 'x-uikit-probe',
  platform: 'ios',
  target: 'LabProbes.UIKitProbe',
  contract: { input: [], output: {} },
});
