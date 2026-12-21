import { nativeElement } from '@motujs/native-islands';

// The lab's API cases (../ApiCases), not a sample: one case per SwiftUI symbol, generated from its
// declaration by oracle/coverage/generate.mjs. The view shows the case named by `name`; each case is
// one lagoon state (api-case.evidence.ts, generated).
export const element = nativeElement({
  tag: 'x-api-case',
  platform: 'ios',
  target: 'ApiCases.ApiCase',
  contract: { input: ['name'], output: {} },
});
