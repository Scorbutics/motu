import type { DockTab, WishCardModel } from '../../shared/new-look';

/** The new look's list: all of it HOST-FED by WishListViewModel (WishListUiState), which every tap goes to. */
export interface WishesRegion {
  /** One wish of the list, as WishCardMapper.kt makes it from the shared WishEntity. */
  wish: WishCardModel;
  /** Where the dock stands: the wishes, what came true, or the label picked from its sheet. */
  tab: DockTab;
  doneCount: number;
}

export type ProducedWishesKeys = never;
