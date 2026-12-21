import { nativeElement } from '@motujs/native-islands';

// The lab's device probe (../LabProbes/Sources/DeviceProbe.swift), not a sample: what the device's
// services answer (clipboard, Game Center, haptics, speech and microphone authorization), under the device's own
// answers here, and under each of oracle/knobs.json's knobs in the oracle's case recording.
export const element = nativeElement({
  tag: 'x-device-probe',
  platform: 'ios',
  target: 'LabProbes.DeviceProbe',
  contract: { input: [], output: {} },
});
