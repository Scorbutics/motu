import { nativeElement } from '@motujs/native-islands';

// Expenso's App, as the system starts it: a book of income and expenses, empty until one is added (its form, its
// filters, its settings), kept by Core Data. The whole app, on the whole screen, safe areas included.
// Laid out by swift/linux-renderer/oracle/apps/launch.mjs from sameersyd/Expenso-iOS (../../apps.sh).
export const element = nativeElement({
  tag: 'x-expenso-app',
  platform: 'ios',
  target: 'Expenso_iOS.App',
  contract: { input: [], output: {} },
});
