import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: SortBottomSheetContent(currentSortMode: WishSortMode, onSortModeSelected: (WishSortMode) -> Unit)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/old/screens/wish_list/components/SortBottomSheetContent.kt.
export const element = nativeElement({
  tag: 'x-sort-menu',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.old.screens.wish_list.components.SortBottomSheetContentKt.SortBottomSheetContent',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'currentSortMode', default: 'Default' }],
    output: { onSortModeSelected: 'sort' },
  },
});
