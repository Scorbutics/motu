import { nativeElement } from '@motujs/native-islands';
import { headphonesCard } from '../shared/new-look';

// The app's own composable, unchanged: WishRow(model: WishCardModel, onClick: () -> Unit, onLongClick: () -> Unit, selection: WishSelection = NONE)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/components/wish/row/WishRow.kt.
export const element = nativeElement({
  tag: 'x-wish-row',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.components.wish.row.WishRowKt.WishRow',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'model', default: headphonesCard }, 'selection'],
    output: { onClick: 'open', onLongClick: 'select' },
  },
});
