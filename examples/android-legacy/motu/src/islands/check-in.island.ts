import { nativeElement } from '@motujs/native-islands';

// The app's own Fragment, unchanged: CheckInFragment (setStatus(CharSequence, boolean), setCheckedIn(boolean),
// setOnCheckInListener(OnCheckInListener)), in examples/android-legacy/app/src/main/java/com/example/inspect/CheckInFragment.java.
export const element = nativeElement({
  tag: 'x-check-in',
  platform: 'android',
  target: 'com.example.inspect.CheckInFragment',
  contract: {
    // `status` is setStatus's two parameters: [text, warning].
    input: ['status', 'checkedIn'],
    output: { onCheckIn: 'check-in' },
  },
});
