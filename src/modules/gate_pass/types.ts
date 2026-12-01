/**
 * The types of the Gate pass module, in one place for the screens, the other modules and the tests. They are inferred from the
 * zod schemas in `schemas.ts` (what the server sends) and written out there (what the form holds), so there is one source.
 */
export type {
  ApprovalStep,
  CreateBody,
  FormLink,
  GatePass,
  GatePassRow,
  ItemValues,
  PassFormValues,
  PassItem,
  PassPerson,
  PassStage,
  PassStatus,
  PassStep,
  QrLinks,
  ReferenceType,
  StepNumber,
} from './schemas';
export type { Draft } from './draft';
export type { ListScope } from './keys';
export type { Decision } from './outbox';
