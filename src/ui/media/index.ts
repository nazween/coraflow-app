/**
 * Media: the full-screen photo viewer every surface of the app opens a photo in (task Y-APP-01). `PhotoViewer` is the component;
 * the label helpers give a thumbnail that opens it the words a screen reader hears ("Photo 2 of 5, opens full screen").
 * The gesture maths are in ./zoomMath (pure functions, imported by file by their tests) and the gesture in ./useViewerGestures.
 */
export {
  MARK_UP_LABEL,
  PHOTO_LOAD_ERROR_TITLE,
  PHOTO_RETRY_LABEL,
  PhotoViewer,
  VIEWER_EXIT_MS,
  type PhotoViewerProps,
  type ViewerPhoto,
} from './PhotoViewer';
export { CLOSE_PHOTO_LABEL, OPENS_FULL_SCREEN, openPhotoLabel, photoName } from './labels';
