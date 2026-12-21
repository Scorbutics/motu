import { nativeElement } from '@motujs/native-islands';

// The app's own Fragment, unchanged: PhotosFragment and its OnTakePhotoListener, in
// examples/android-legacy/app/src/main/java/com/example/inspect/PhotosFragment.java. The photos it lists are
// handed to it by InspectionActivity (addPhoto) once the camera answers: not an input.
export const element = nativeElement({
  tag: 'x-photos',
  platform: 'android',
  target: 'com.example.inspect.PhotosFragment',
  contract: {
    input: [],
    output: { onTakePhoto: 'take-photo' },
  },
});
