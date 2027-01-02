import { nativeElement } from '@motujs/native-islands';

// Game2048's App, as the system starts it: GameView with a new GameState in its environment. The whole app, on the whole screen, safe areas included.
// swift/linux-renderer/examples/ios-samples/upstream/Samples/Game2048/Sources/Game.swift
export const element = nativeElement({
  tag: 'x-game-app',
  platform: 'ios',
  target: 'Game2048.Game',
  contract: { input: [], output: {} },
});
