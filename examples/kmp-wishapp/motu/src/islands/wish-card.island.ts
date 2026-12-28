import { nativeElement } from '@motujs/native-islands';
import { headphonesCard } from '../shared/new-look';

// The app's own composable, unchanged: WishCard(model: WishCardModel, onClick: () -> Unit, onLongClick: () -> Unit, selection: WishSelection = NONE)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/components/wish/card/WishCard.kt.
export const element = nativeElement({
  tag: 'x-wish-card',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.components.wish.card.WishCardKt.WishCard',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'model', default: headphonesCard }, 'selection'],
    output: { onClick: 'open', onLongClick: 'select' },
  },
});
