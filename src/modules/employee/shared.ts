/**
 * What the head-of-department screens (`src/modules/employee/hod/`, task D-APP-02) take from the HR side of the module.
 * Import from here, not from the component files, so that this list is the one place that says what is shared.
 *
 *   components   EmployeeRow (+ workLine, isVerified), EmployeeCard, EmployeeForm, DateField, FlagSwitches, DocumentsGroup,
 *                FormScroll (the keyboard-aware scroll area of a long form, inside <Screen scroll="list">)
 *   schemas      the server shapes and their parsers, the form schema and the request-body builders
 *   status       requestStatusChange (optimistic change + 5 s Undo through the outbox) and the outbox kind
 *   keys, hooks  the query keys, useEmployeeOptions, useDebouncedValue, useBlockScreenCapture (call it on every screen and
 *                sheet body instead of usePreventScreenCapture(): it gives each mounted instance its own key)
 *   dates        the Maldives-day helpers the form uses
 *   others       useRetryKey (one Idempotency-Key per body; call settle(error) after a failed send), useGo, useGoBack, refreshEmployees, ChoiceRow
 *
 * `EmployeeForm` in mode `hod` shows the personal fields and a required Position, and never department, role, status or the
 * permission switches; its `onSubmit` value contains `position`. For a change, `buildUpdateBody(initial, values, { mode: 'hod',
 * showAdminFields: false })` gives the personal fields that changed plus the position (the head-of-department PATCH refuses a
 * change without it); `buildCreateBody(values, { mode: 'hod' })` gives the add body without department, role, status and flags.
 */
export { DateField, type DateFieldProps } from './components/DateField';
export { DocumentsGroup, ExpiryPill, type DocumentsGroupProps } from './components/DocumentsGroup';
export { EmployeeCard, type EmployeeCardProps } from './components/EmployeeCard';
export { EmployeeForm, type EmployeeFormProps } from './components/EmployeeForm';
export { EmployeeRow, isVerified, workLine, type EmployeeRowProps } from './components/EmployeeRow';
export { FlagSwitches, type FlagOption, type FlagSwitchesProps } from './components/FlagSwitches';
export { FormScroll, type FormScrollProps } from './components/FormScroll';
export { ChoiceRow, FormLabel, InlineError, type ChoiceRowProps } from './components/ChoiceField';

export * from './schemas';

export { EMPLOYEE_HOD_ROOT, EMPLOYEE_MODULE, employeeKeys, employeeOptionsKey } from './keys';
export { useBlockScreenCapture, useDebouncedValue, useEmployeeOptions } from './hooks';
export { STATUS_KIND, applyOptimisticStatus, requestStatusChange, type StatusChangeInput } from './status';
export * from './dates';
export { isFinalAnswer, useRetryKey } from './retryKey';
export { EMPLOYEE_HOME, refreshEmployees, useGo, useGoBack } from './navigation';
