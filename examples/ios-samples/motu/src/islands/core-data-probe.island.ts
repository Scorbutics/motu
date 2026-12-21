import { nativeElement } from '@motujs/native-islands';

// The lab's Core Data probe (../LabProbes/Sources/CoreDataProbe.swift), not a sample:
// a Core Data container of its own model, read through @FetchRequest and counts.
export const element = nativeElement({
  tag: 'x-core-data-probe',
  platform: 'ios',
  target: 'LabProbes.CoreDataProbe',
  contract: { input: [], output: {} },
});
