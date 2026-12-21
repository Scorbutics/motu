import { nativeElement } from '@motujs/native-islands';

// The lab's objects probe (../LabProbes/Sources/ObjectsProbe.swift), not a sample: a model object handed down as apps hand one: @StateObject, @ObservedObject, .environmentObject and @EnvironmentObject, an environment value by key path.
// Counted among the most used APIs in open-source apps (oracle/coverage/weights.json).
export const element = nativeElement({
  tag: 'x-objects-probe',
  platform: 'ios',
  target: 'LabProbes.ObjectsProbe',
  contract: { input: [], output: {} },
});
