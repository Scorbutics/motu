import { nativeElement } from '@motujs/native-islands';

// HelloWorld's ContentView, unchanged: a globe symbol and "Hello, world!", no parameters.
// ../upstream/Samples/HelloWorld/Sources/ContentView.swift.
export const element = nativeElement({
  tag: 'x-hello-world',
  platform: 'ios',
  target: 'HelloWorld.ContentView',
  contract: { input: [], output: {} },
});
