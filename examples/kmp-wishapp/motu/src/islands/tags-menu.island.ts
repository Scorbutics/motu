import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: TagsSheetContent(tagsWithWishCount: List<TagWithWishCount>, wishesFilter: WishesFilter, currentWishesCount: Long, completedWishesCount: Long, onNavItemSelected: (WishesFilter) -> Unit, onEditTagsClicked: () -> Unit)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/old/screens/wish_list/components/TagsSheetContent.kt.
export const element = nativeElement({
  tag: 'x-tags-menu',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.old.screens.wish_list.components.TagsSheetContentKt.TagsSheetContent',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'tagsWithWishCount', default: [] }, { name: 'wishesFilter', default: 'All' }, { name: 'currentWishesCount', default: 0 }, { name: 'completedWishesCount', default: 0 }],
    output: { onNavItemSelected: 'filter', onEditTagsClicked: 'edit-tags' },
  },
});
