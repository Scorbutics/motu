import type { ReorderButtonState, TagWithWishCount, WishEntity, WishesFilter, WishSortMode } from '../../shared/demo';

/** The classic list screen's state: MainScreenState.kt's fields, with the counts beside it in WishListViewModel. */
export interface ClassicListRegion {
  /** HOST-FED: the wishes the list shows; WishListViewModel reads them again when `filter` or `sort` moves. */
  wishes: WishEntity[];
  /** HOST-FED: the wish drawn here, the first of the list. */
  wish: WishEntity;
  tagsWithWishCount: TagWithWishCount[];
  currentWishesCount: number;
  completedWishesCount: number;
  /** HOST-FED: hidden with one wish or none (WishListViewModel). */
  reorder: ReorderButtonState;
  /** What the list shows: everything current, what came true, or one label's. PRODUCED by `tags` (its `filter`). */
  filter: WishesFilter;
  /** PRODUCED by `sort` (its `sort`). */
  sort: WishSortMode;
}

export type ProducedClassicListKeys = 'filter' | 'sort';
