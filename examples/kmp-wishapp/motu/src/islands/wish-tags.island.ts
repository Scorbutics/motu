import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: WishTags(tags: List<TagEntity>, shownTagId: String?, onTagClick: (TagEntity) -> Unit, onAddTag: () -> Unit)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/screens/wish/WishScreenParts.kt.
export const element = nativeElement({
  tag: 'x-wish-tags',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.screens.wish.WishScreenPartsKt.WishTags',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'tags', default: [] }, 'shownTagId'],
    output: { onTagClick: 'tag', onAddTag: 'add-tag' },
  },
});
