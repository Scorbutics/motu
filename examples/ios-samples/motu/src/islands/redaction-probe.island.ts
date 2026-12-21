import { nativeElement } from '@motujs/native-islands';

// The lab's redaction probe (../LabProbes/Sources/RedactionProbe.swift), not a sample: texts set plain
// and redacted as a placeholder side by side over colour fills whose frames the oracle reports, so the
// placeholder's shape can be told from the characters, sizes and weights it replaces.
export const element = nativeElement({
  tag: 'x-redaction-probe',
  platform: 'ios',
  target: 'LabProbes.RedactionProbe',
  contract: { input: [], output: {} },
});
