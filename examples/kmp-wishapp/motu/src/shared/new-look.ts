// What the NEW look's components take: the Android app's own models (ui/components), made by its mappers from
// the shared entities. The cards below are WishCardMapper.kt's `toWishCardModel()` applied to the demo wishes.
import type { ImageRef } from './demo';

/** `enum class PaperTone` (ui/theme/Color.kt): a label's colour, and PEACH for a wish with no label. */
export type PaperTone = 'PEACH' | 'BUTTER' | 'MINT' | 'SKY' | 'LILAC' | 'ROSE' | 'LIME' | 'AQUA' | 'IRIS' | 'ORCHID' | 'SAND';

/** `sealed interface DockTab` (ui/components/dock/FloatingDock.kt). */
export type DockTab = 'Wishes' | 'Done' | { $type: 'Tag'; title: string; tone: PaperTone };

/** `data class WishCardModel(…)`; `photos: List<Any>` is whatever Coil loads (the app gives it ImageRefs). */
export interface WishCardModel {
  id: string;
  title: string;
  comment: string;
  linkHost: string | null;
  linksCount: number;
  shownTag: string | null;
  otherTagsCount: number;
  photos: ImageRef[];
  isCompleted: boolean;
  tone: PaperTone;
}

export const headphonesCard: WishCardModel = {
  id: 'headphones', title: 'Wireless headphones',
  comment: 'With noise cancelling, preferably black. Would love to have them by the vacation.',
  linkHost: 'example.com', linksCount: 2, shownTag: 'Electronics', otherTagsCount: 0, photos: [], isCompleted: false, tone: 'BUTTER',
};
export const coffeeMachineCard: WishCardModel = {
  id: 'coffee-machine', title: 'Coffee machine', comment: 'Espresso machine with a milk frother',
  linkHost: 'example.com', linksCount: 1, shownTag: 'Home', otherTagsCount: 1, photos: [], isCompleted: false, tone: 'SKY',
};
/** The same wish in the list filtered by its label: the label is the screen's title then, not the card's. */
export const coffeeMachineInHome: WishCardModel = { ...coffeeMachineCard, shownTag: null };
export const smartSpeakerCard: WishCardModel = {
  id: 'smart-speaker', title: 'Smart speaker', comment: '',
  linkHost: null, linksCount: 0, shownTag: 'Electronics', otherTagsCount: 0, photos: [], isCompleted: true, tone: 'BUTTER',
};
