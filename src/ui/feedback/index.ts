/**
 * Feedback and states: the messages a screen shows while it loads, when there is nothing to show, when a load
 * failed, when the phone is offline and when the person may not open something. Plain props only: nothing here
 * imports src/lib. Toasts, sheets and the tab bar are in ../overlays.
 */
export { Banner, type BannerAction, type BannerProps, type BannerTone } from './Banner';
export { OfflineBanner, offlineCopy, type ConnectionStatus, type OfflineBannerProps } from './OfflineBanner';
export { Skeleton, type SkeletonProps } from './Skeleton';
export { SkeletonRow, type SkeletonLeading, type SkeletonRowProps } from './SkeletonRow';
export { EmptyState, type EmptyStateProps, type StateAction, type StateTone } from './EmptyState';
export { ErrorState, GENERIC_ERROR_SENTENCE, errorSentence, type ErrorLike, type ErrorStateProps } from './ErrorState';
export { ForbiddenState, type ForbiddenStateProps } from './ForbiddenState';
export { ProgressBar, type ProgressBarProps } from './ProgressBar';
// The ring that turns while something works lives with the primitives; it is re-exported so that a screen finds it here.
export { Spinner, type SpinnerProps } from '@/ui/primitives';
// The gallery entries, under a name that cannot clash when a barrel re-exports every folder. The dev gallery also imports
// them by file, as it does the primitives': `import { stories } from '@/ui/feedback/stories'`.
export { stories as feedbackStories } from './stories';
