/**
 * The workflow kit: the pieces every Wave B module shares, so that every approval, list, form and people picker in the app
 * behaves the same. Built from the mockup's phone 5 ("Approvals · exit pass"). Read README.md for one example per export.
 *
 *   import { CursorList, ModalDetail, PersonHeader, OutBackCard, FactsCard, ApprovalRoute, ApproveBar, RejectSheet,
 *            useUndoableAction, StaffPicker, QrCard, QrScanner, FormScreen, applyFieldErrors, useSubmit } from '@/features/workflow';
 *
 * Modules import from here and never from a file inside this folder. Nothing in this folder imports `src/modules` or
 * `src/lib/api`; the data comes in through props.
 */
export type { Can, Person, Step } from './types';

// Lists
export { CursorList, type CursorListProps } from './CursorList';
export { COLLAPSE_FADE_MS, COLLAPSE_HEIGHT_MS, CollapsingItem, type CollapsingItemProps } from './CollapsingItem';

// An approval's detail
export { FOOTER_ROOM, MODAL_DETAIL_SCREEN_OPTIONS, ModalDetail, type ModalDetailProps } from './ModalDetail';
export { PersonHeader, personMeta, type PersonHeaderProps } from './PersonHeader';
export { OutBackCard, type OutBackCardProps, type OutBackTime } from './OutBackCard';
export { FactsCard, type Fact, type FactsCardProps } from './FactsCard';
export { ApprovalRoute, stepCaption, stepPhrase, stepSentence, type ApprovalRouteProps } from './ApprovalRoute';
export { StatusPill, type StatusPillProps } from './StatusPill';

// Approve, reject, undo
export {
  ApproveBar,
  BUTTON_HEIGHT,
  CHECK_DELAY_MS,
  CHECK_DRAW_MS,
  CIRCLE_SIZE,
  REJECT_WIDTH,
  SETTLE_MS,
  SETTLE_REDUCED_MS,
  type ApproveBarProps,
} from './ApproveBar';
export { REJECT_HINT, RejectSheet, rejectReasonText, type RejectResult, type RejectSheetProps } from './RejectSheet';
export {
  ALREADY_SENT_MESSAGE,
  NOT_SAVED_MESSAGE,
  UndoOutboxProvider,
  runUndoable,
  useUndoableAction,
  type UndoOutbox,
  type UndoableAction,
  type UndoableActionOptions,
  type UndoableRunInput,
} from './useUndoableAction';

// People
export { SEARCH_DEBOUNCE_MS, StaffPicker, type StaffPickerProps, type StaffSearch } from './StaffPicker';
export { ParticipantList, type ParticipantListProps } from './ParticipantList';

// QR codes
export { QR_INK, QR_PAPER, QUIET_ZONE_MODULES, QrCard, moduleCount, qrGeometry, type QrCardProps } from './QrCard';
export { CAMERA_PURPOSE, QrScanner, SCAN_DEBOUNCE_MS, type QrScannerProps } from './QrScanner';

// Forms
export { DISCARD_MESSAGE, DISCARD_TITLE, FormScreen, type FormScreenProps } from './FormScreen';
export { applyFieldErrors, type ApplyFieldErrorsOptions, type FieldErrorSource } from './formErrors';
export { useSubmit, type UseSubmitOptions, type UseSubmitResult } from './useSubmit';

// The dev gallery
export { stories, stories as workflowStories } from './stories';
