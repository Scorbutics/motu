import { nativeElement } from '@motujs/native-islands';

// The lab's SwiftData probe (../LabProbes/Sources/SwiftDataProbe.swift), not a sample:
// an in-memory SwiftData container, read through @Query and fetchCount.
export const element = nativeElement({
  tag: 'x-swift-data-probe',
  platform: 'ios',
  target: 'LabProbes.SwiftDataProbe',
  contract: { input: [], output: {} },
});
