import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: WishListBottomBar(wishes: List<WishEntity>, wishesFilter: WishesFilter, sortMode: WishSortMode, onShareClick, onMenuClick, onSortClick: () -> Unit, reorderButtonState: ReorderButtonState, onReorderClick, onAddWishClicked: () -> Unit)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/old/screens/wish_list/components/WishListBottomBar.kt.
export const element = nativeElement({
  tag: 'x-list-bar',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.old.screens.wish_list.components.WishListBottomBarKt.WishListBottomBar',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'wishes', default: [] }, { name: 'wishesFilter', default: 'All' }, { name: 'sortMode', default: 'Default' }, { name: 'reorderButtonState', default: 'Hidden' }],
    output: { onShareClick: 'share', onMenuClick: 'menu', onSortClick: 'open-sort', onReorderClick: 'reorder', onAddWishClicked: 'add' },
  },
});
