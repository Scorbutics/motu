import { nativeElement } from '@motujs/native-islands';

// The app's own Fragment, unchanged: SiteInfoFragment.newInstance(String name, String address, String reference,
// String lastInspected), in examples/android-legacy/app/src/main/java/com/example/inspect/SiteInfoFragment.java.
export const element = nativeElement({
  tag: 'x-site-info',
  platform: 'android',
  target: 'com.example.inspect.SiteInfoFragment',
  contract: {
    // The factory's parameters, by name: a Fragment built without them shows an empty site.
    input: ['name', 'address', 'reference', 'lastInspected'],
    output: {},
  },
});
