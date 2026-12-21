import { nativeElement } from '@motujs/native-islands';

// The app's own view, unchanged: YouPicker(members: [Member] = [], me: String? = nil, onPick: (String?) -> Void)
// in examples/ios-hello/Sources/SettleKit/YouPicker.swift.
export const element = nativeElement({
  tag: 'x-you-picker',
  platform: 'ios',
  target: 'SettleKit.YouPicker',
  contract: {
    // Every input is a Swift parameter with a default of its own, so the island renders from defaults alone.
    input: ['members', 'me'],
    output: { onPick: 'pick' },
  },
});
