import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: FloatingDock(selected: DockTab, doneCount: Long, onWishesClick, onDoneClick, onTagsClick, onAddClick: () -> Unit)
// in upstream/app/src/main/java/ru/vitaliy/belyaev/wishapp/ui/components/dock/FloatingDock.kt.
export const element = nativeElement({
  tag: 'x-floating-dock',
  platform: 'android',
  target: 'ru.vitaliy.belyaev.wishapp.ui.components.dock.FloatingDockKt.FloatingDock',
  contract: {
    // The composable declares no defaults for these: each is what the app starts with, or its demo's first wish.
    input: [{ name: 'selected', default: 'Wishes' }, { name: 'doneCount', default: 0 }],
    output: { onWishesClick: 'wishes', onDoneClick: 'done', onTagsClick: 'tags', onAddClick: 'add' },
  },
});
