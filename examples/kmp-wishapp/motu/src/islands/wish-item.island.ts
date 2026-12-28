import { nativeElement } from '@motujs/native-islands';
import { headphones } from '../shared/demo';

// The app's own composable, unchanged: WishItemBlock(wishItem: WishEntity, isSelected: Boolean, horizontalOuterPadding: Dp, onWishClicked, onWishLongPress: (WishEntity) -> Unit, reorderButtonState: ReorderButtonState, onMoveItem: (WishEntity, MoveDirection) -> Unit)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/old/screens/wish_list/components/WishItemBlock.kt.
export const element = nativeElement({
  tag: 'x-wish-item',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.old.screens.wish_list.components.WishItemBlockKt.WishItemBlock',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'wishItem', default: headphones }, { name: 'isSelected', default: false }, { name: 'horizontalOuterPadding', default: 8 }, { name: 'reorderButtonState', default: 'Hidden' }],
    output: { onWishClicked: 'open', onWishLongPress: 'select', onMoveItem: 'move' },
  },
});
