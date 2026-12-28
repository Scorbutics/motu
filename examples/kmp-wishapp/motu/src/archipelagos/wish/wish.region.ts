import type { TagEntity } from '../../shared/demo';

/** One wish's screen (new look): all of it HOST-FED by WishViewModel from the wish it opened. */
export interface WishRegion {
  tags: TagEntity[];
  /** The label its card shows: the one chosen for it, else the first (WishEntity.shownTag). */
  shownTagId: string | null;
  /** Its first link. */
  link: string;
  hasLink: boolean;
  isCompleted: boolean;
}

export type ProducedWishKeys = never;
