import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: WishActions(isCompleted: Boolean, hasLink: Boolean, onOpenLink, onCameTrue, onWishAgain: () -> Unit)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/screens/wish/WishScreenParts.kt.
export const element = nativeElement({
  tag: 'x-wish-actions',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.screens.wish.WishScreenPartsKt.WishActions',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'isCompleted', default: false }, { name: 'hasLink', default: false }],
    output: { onOpenLink: 'open-link', onCameTrue: 'came-true', onWishAgain: 'wish-again' },
  },
});
