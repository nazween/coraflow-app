/**
 * The operations kit: the shared pieces every Wave C module builds with, so that housekeeping, attendance, the city ledger,
 * audits, transport and the rest do not each invent a signature pad, a period stepper or an export button. See README.md for one
 * example of each export.
 *
 *   import { SignaturePad, PeriodStepper, MonthStepper, BarChart, LineChart, StatGrid, ExportButton, PhotoStrip,
 *            useLiveQuery, useDraft, DateField, TimeField, StaffPicker } from '@/features/opskit';
 *
 * Modules import from the folder, never from a file inside it. The kit re-exports, unchanged, the date and time fields of the date
 * kit (`@/features/datetime`) and the people picker and `Person` type of the workflow kit (`@/features/workflow`), so a Wave C
 * module imports everything from here and no second picker exists. Nothing here imports a module.
 */

// Signing, stepping through periods, numbers and pictures
export {
  SIGNATURE_CHANGE_DELAY_MS,
  SIGNATURE_HINT,
  SIGNATURE_LABEL,
  SIGNATURE_PAD_HEIGHT,
  SIGNATURE_STROKE_WIDTH,
  SignaturePad,
  type SignaturePadHandle,
  type SignaturePadProps,
} from './SignaturePad';
export {
  SIGNATURE_DATA_URL_PREFIX,
  SIGNATURE_MAX_BYTES,
  SIGNATURE_MAX_HEIGHT,
  SIGNATURE_MAX_WIDTH,
  SignatureTooLargeError,
} from './signatureExport';
export { PeriodStepper, type PeriodStepperProps } from './PeriodStepper';
export { MonthStepper, type MonthStepperProps } from './MonthStepper';
export { BarChart, type BarChartProps } from './BarChart';
export { LineChart, type LineChartProps } from './LineChart';
export type { ChartPoint, ChartTone } from './chartMath';
export { StatGrid, type StatGridProps, type StatItem } from './StatGrid';
export {
  EXPORT_FAILED_MESSAGE,
  EXPORT_NO_SHARE_MESSAGE,
  ExportButton,
  exportFailure,
  exportUrl,
  type ExportButtonProps,
  type ExportTone,
} from './ExportButton';
export {
  ADD_PHOTO_LABEL,
  CAMERA_DENIED_MESSAGE,
  LIBRARY_DENIED_MESSAGE,
  PHOTO_TILE,
  PhotoStrip,
  type PhotoState,
  type PhotoStripProps,
  type StripPhoto,
} from './PhotoStrip';

// Data
export { useLiveQuery, type LiveQueryOptions } from './useLiveQuery';
export { useDebouncedCallback, type DebouncedCallbackOptions, type DebouncedFunction } from './useDebouncedCallback';
export { DRAFT_PREFIX, DRAFT_SAVE_DELAY_MS, useDraft, type DraftState } from './useDraft';

// Periods, months and the old portal's dates
export * from './period';
export * from './legacyDates';

// From the other kits, unchanged
export { DateField, TimeField, type DateFieldProps, type TimeFieldProps } from '@/features/datetime';
export { StaffPicker, type Person, type StaffPickerProps, type StaffSearch } from '@/features/workflow';

// The dev gallery
export { stories as opskitStories } from './stories';
