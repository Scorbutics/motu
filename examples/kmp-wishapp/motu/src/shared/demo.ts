// THE APP'S DEMO DATA: what WishApp's own screenshots show — app/src/androidTest/…/screenshots/DemoData.kt,
// its English texts, transcribed (Kotlin cannot be imported from here). Labels take their colours as the app
// gives them, the least used first (TagColor.leastUsed), so in the order DemoData creates them. Only the ids
// are ours: the app's are random UUIDs.
//
// The types are the SHARED module's (shared/src/commonMain/…/domain/entity): what the Android app and the iOS
// app both hold. A `data object` is its name; a class of a sealed type is its fields beside `$type`.

/** `enum class TagColor`. */
export type TagColor = 'BUTTER' | 'MINT' | 'SKY' | 'LILAC' | 'ROSE' | 'LIME' | 'AQUA' | 'IRIS' | 'ORCHID' | 'SAND';

/** `data class TagEntity(id, title, color = BUTTER)`. */
export interface TagEntity {
  id: string;
  title: string;
  color: TagColor;
}

/** `data class TagWithWishCount(tag, wishesCount: Long)`: how many CURRENT wishes carry the label. */
export interface TagWithWishCount {
  tag: TagEntity;
  wishesCount: number;
}

/** `data class ImageRef(id, wishId)`: the bytes stay in the app's database. */
export interface ImageRef {
  id: string;
  wishId: string;
}

/** `data class WishEntity(…)`. */
export interface WishEntity {
  id: string;
  title: string;
  /** Every link in one string, '|' between them (LinksAdapter), as the database keeps them; `links` is that string read. */
  link: string;
  links: string[];
  comment: string;
  isCompleted: boolean;
  createdTimestamp: number;
  updatedTimestamp: number;
  position: number;
  tags: TagEntity[];
  images: ImageRef[];
  completedTimestamp: number | null;
  shownTagId: string | null;
}

/** `sealed class WishSortMode`, five `data object`s. */
export type WishSortMode = 'Default' | 'CreatedDateNewest' | 'CreatedDateOldest' | 'TitleAZ' | 'TitleZA';

/** `sealed class WishesFilter` (the Android app's, ui/old/screens/wish_list/entity). */
export type WishesFilter = 'All' | 'Completed' | { $type: 'ByTag'; tag: TagEntity };

/** `sealed class ReorderButtonState` (MainScreenState.kt). */
export type ReorderButtonState = 'Hidden' | { $type: 'Visible'; isEnabled: boolean };

export const electronics: TagEntity = { id: 'electronics', title: 'Electronics', color: 'BUTTER' };
export const books: TagEntity = { id: 'books', title: 'Books', color: 'MINT' };
export const home: TagEntity = { id: 'home', title: 'Home', color: 'SKY' };
export const travel: TagEntity = { id: 'travel', title: 'Travel', color: 'LILAC' };

/** 2026-05-04, 09:00 UTC, and a minute apart: DemoData inserts them one after the other. */
const START = Date.UTC(2026, 4, 4, 9);
const wish = (n: number, id: string, title: string, more: Partial<WishEntity>): WishEntity => ({
  id, title, link: '', links: [], comment: '', isCompleted: false,
  createdTimestamp: START + n * 60_000, updatedTimestamp: START + n * 60_000, position: n,
  tags: [], images: [], completedTimestamp: null, shownTagId: null, ...more,
});

/** The current wishes, as the screen lists them: the last added first. */
export const wishes: WishEntity[] = [
  wish(6, 'headphones', 'Wireless headphones', {
    comment: 'With noise cancelling, preferably black. Would love to have them by the vacation.',
    link: 'https://example.com/headphones|https://example.org/headphones-review',
    links: ['https://example.com/headphones', 'https://example.org/headphones-review'],
    tags: [electronics],
  }),
  wish(5, 'coffee-machine', 'Coffee machine', {
    comment: 'Espresso machine with a milk frother',
    link: 'https://example.com/coffee-machine', links: ['https://example.com/coffee-machine'], tags: [home, electronics],
  }),
  wish(4, 'master-and-margarita', 'The Master and Margarita', { comment: 'Illustrated gift edition', tags: [books] }),
  wish(3, 'georgia', 'Trip to Georgia', { comment: 'Tbilisi and Kazbegi, ideally in September', tags: [travel] }),
  wish(2, 'desk-lamp', 'Desk lamp', { tags: [home] }),
  wish(1, 'backpack', 'Laptop backpack', { link: 'https://example.com/backpack', links: ['https://example.com/backpack'], tags: [travel] }),
  wish(0, 'e-reader', 'E-reader', { comment: '7-inch screen or larger', tags: [electronics, books] }),
];

/** The ones that came true. */
export const completedWishes: WishEntity[] = [
  wish(8, 'smart-speaker', 'Smart speaker', { isCompleted: true, tags: [electronics], completedTimestamp: START + 9 * 60_000 }),
  wish(7, 'blanket', 'Blanket', { comment: 'Grey wool', isCompleted: true, tags: [home], completedTimestamp: START + 9 * 60_000 }),
];

const carrying = (tag: TagEntity): TagWithWishCount => ({ tag, wishesCount: wishes.filter((w) => w.tags.includes(tag)).length });
export const tagsWithWishCount: TagWithWishCount[] = [electronics, books, home, travel].map(carrying);

export const headphones: WishEntity = wishes[0]!;
export const coffeeMachine: WishEntity = wishes[1]!;
export const smartSpeaker: WishEntity = completedWishes[0]!;
