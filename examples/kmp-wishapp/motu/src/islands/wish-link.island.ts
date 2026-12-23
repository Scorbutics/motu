import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: LinkRow(link: String, onOpen: () -> Unit, onMenu: () -> Unit)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/screens/wish/WishScreenParts.kt.
export const element = nativeElement({
  tag: 'x-wish-link',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.screens.wish.WishScreenPartsKt.LinkRow',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'link', default: 'https://example.com/coffee-machine' }],
    output: { onOpen: 'open', onMenu: 'menu' },
  },
});
