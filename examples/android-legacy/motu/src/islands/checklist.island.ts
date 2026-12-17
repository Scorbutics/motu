import { nativeElement } from '@motujs/native-islands';

// The app's own Fragment, unchanged: ChecklistFragment.newInstance(ArrayList<String> items) and its
// OnChecklistChangedListener, in examples/android-legacy/app/src/main/java/com/example/inspect/ChecklistFragment.java.
export const element = nativeElement({
  tag: 'x-checklist',
  platform: 'android',
  target: 'com.example.inspect.ChecklistFragment',
  contract: {
    input: ['items'],
    output: { onItemChecked: 'item-checked', onNotesChanged: 'notes-changed' },
  },
});
