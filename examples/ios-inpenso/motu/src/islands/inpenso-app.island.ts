import { nativeElement } from '@motujs/native-islands';

// Inpenso's App, as the system starts it, over the sample data of ../../sample.json. The whole app, on the whole
// screen, safe areas included. Laid out by swift/linux-renderer/oracle/apps/launch.mjs (../../apps.sh).
export const element = nativeElement({
  tag: 'x-inpenso-app',
  platform: 'ios',
  target: 'Inpenso.App',
  contract: { input: [], output: {} },
});
