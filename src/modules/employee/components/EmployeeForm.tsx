import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { Banner, Button, Card, Field, Group, Section, Segmented, Text, useTheme } from '@/ui';

import { checkEmployee } from '../api';
import {
  buildEmployeeFormSchema,
  emptyEmployeeFormValues,
  formFields,
  staffIdRegex,
  type CheckAnswer,
  type EmployeeFormIntent,
  type EmployeeFormMode,
  type EmployeeFormValues,
  type EmployeeOptions,
} from '../schemas';
import { ChoiceRow, FormLabel, InlineError } from './ChoiceField';
import { DateField } from './DateField';
import { FlagSwitches } from './FlagSwitches';

export interface EmployeeFormProps {
  /** `hr`: the full form. `hod`: the personal fields and a required Position; never department, role, status or switches. */
  mode: EmployeeFormMode;
  /** `create` (default) asks for the staff ID and checks it; `edit` shows it read-only and adds the documents. */
  intent?: EmployeeFormIntent;
  /**
   * Show department, position, role, status and the permission switches (`hr` mode only). Adding a person always has them;
   * editing has them only for a person who holds `employee.admin_fields`. Default: true in `hr` mode.
   */
  showAdminFields?: boolean;
  /** The pick lists (departments, roles, switches, staff-ID rule). */
  options: EmployeeOptions;
  /** The person's current values (edit). */
  initialValues?: EmployeeFormValues;
  submitLabel?: string;
  /**
   * Called with the checked values. It may throw: an `ApiError` with field messages is put under the inputs it names, any
   * other error is shown as a message above the button. The button shows its spinner until this settles.
   */
  onSubmit: (values: EmployeeFormValues) => void | Promise<void>;
  /** True while there is no connection: the button is disabled and says why. */
  disabled?: boolean;
  /**
   * The call that tells whether a staff ID, email or phone number is already taken, made when a field is left (adding only).
   * `hr` mode uses `POST /hr/employees/check` by default. A head of department has no such route, so `hod` mode checks
   * nothing unless this is given; the server checks again when the form is sent.
   */
  checkDuplicates?: (fields: { staff_id?: string; email?: string; phone_number?: string }) => Promise<CheckAnswer>;
  testID?: string;
}

type CheckedField = 'staff_id' | 'email' | 'phone_number';
const TAKEN_MESSAGE: Record<CheckedField, string> = {
  staff_id: 'That staff ID is already in use.',
  email: 'That email is already in use.',
  phone_number: 'That phone number is already in use.',
};
const EXISTS_KEY = { staff_id: 'staff_id_exists', email: 'email_exists', phone_number: 'phone_exists' } as const;
const GENDERS = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
];
const STATUSES = [
  { value: 'Active', label: 'Active' },
  { value: 'Inactive', label: 'Inactive' },
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FORM_KEYS: ReadonlySet<string> = new Set(Object.keys(emptyEmployeeFormValues()));

/** A server field name ("flags.can_post_feed") as the form's field ("flags"), or null for one the form does not have. */
function formFieldOf(name: string): keyof EmployeeFormValues | null {
  const root = name.split('.')[0];
  return FORM_KEYS.has(root) ? (root as keyof EmployeeFormValues) : null;
}

/**
 * The add and edit form of the Employees module, shared by the HR screens and (in `hod` mode) by the head-of-department
 * screens. It validates with zod before anything is sent, checks the staff ID, email and phone number on blur when adding
 * (`POST /hr/employees/check`, which tells a duplicate before the person has filled the whole form), and maps a 422 onto the
 * inputs. It holds no request of its own: the screen gives it `onSubmit`.
 */
export function EmployeeForm({
  mode,
  intent = 'create',
  showAdminFields,
  options,
  initialValues,
  submitLabel,
  onSubmit,
  disabled = false,
  checkDuplicates,
  testID = 'employee-form',
}: EmployeeFormProps) {
  const { space } = useTheme();
  const canGrantAdmin = useCan('employee.admin_fields');
  const admin = mode === 'hr' && (showAdminFields ?? true);
  const fields = formFields({ mode, intent, showAdminFields: admin });
  const flagKeys = useMemo(() => options.flags.map((flag) => flag.key), [options.flags]);

  const defaults = useMemo<EmployeeFormValues>(() => {
    const base = emptyEmployeeFormValues(flagKeys);
    if (!initialValues) return base;
    return { ...base, ...initialValues, flags: { ...base.flags, ...initialValues.flags } };
    // The form starts from what it was given once; a later change of the person does not overwrite what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const schema = useMemo(
    () =>
      buildEmployeeFormSchema({
        mode,
        intent,
        showAdminFields: admin,
        staffIdPattern: options.staff_id_pattern,
        initial: initialValues,
      }),
    [mode, intent, admin, options.staff_id_pattern, initialValues],
  );

  const { control, handleSubmit, setError, getValues, formState } = useForm<EmployeeFormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const [banner, setBanner] = useState<string | null>(null);
  // Values the server said are taken, by field. An answer only counts while the field still holds that value.
  const [taken, setTaken] = useState<Partial<Record<CheckedField, string>>>({});
  const checkSeq = useRef<Record<CheckedField, number>>({ staff_id: 0, email: 0, phone_number: 0 });
  const pattern = useMemo(() => staffIdRegex(options.staff_id_pattern), [options.staff_id_pattern]);

  const looksComplete = (field: CheckedField, value: string): boolean => {
    if (value === '') return false;
    if (field === 'staff_id') return pattern.test(value);
    if (field === 'email') return EMAIL.test(value);
    return value.length <= 25;
  };

  const check = checkDuplicates ?? (mode === 'hr' ? checkEmployee : undefined);

  const runCheck = async (field: CheckedField) => {
    if (intent !== 'create' || !check) return;
    const value = getValues(field).trim();
    if (!looksComplete(field, value)) return;
    const seq = (checkSeq.current[field] += 1);
    try {
      const answer = await check({ [field]: field === 'staff_id' ? value.toUpperCase() : value });
      if (seq !== checkSeq.current[field] || getValues(field).trim() !== value) return;
      setTaken((current) => {
        const next = { ...current };
        if (answer[EXISTS_KEY[field]]) next[field] = value;
        else delete next[field];
        return next;
      });
    } catch {
      // No connection or a refusal: the server checks again when the form is sent.
    }
  };

  const takenMessage = (field: CheckedField, value: string): string | undefined =>
    taken[field] !== undefined && taken[field] === value.trim() ? TAKEN_MESSAGE[field] : undefined;

  const submit = handleSubmit(async (values) => {
    setBanner(null);
    if ((['staff_id', 'email', 'phone_number'] as const).some((field) => takenMessage(field, values[field]) !== undefined)) return;
    try {
      await onSubmit(values);
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fields).length > 0) {
        let unplaced = false;
        for (const [name, messages] of Object.entries(error.fields)) {
          const target = formFieldOf(name);
          if (target && messages[0]) setError(target, { type: 'server', message: messages[0] });
          else unplaced = true;
        }
        if (unplaced) setBanner(error.message);
      } else if (isApiError(error) && error.message) {
        setBanner(error.message);
      } else {
        setBanner("Couldn't save. Check your connection and try again.");
      }
    }
  });

  const errorOf = (name: keyof EmployeeFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  const create = intent === 'create';
  const roles = canGrantAdmin ? options.roles : options.roles.filter((role) => role !== 'Admin' && role !== 'Super Admin');

  return (
    <View testID={testID}>
      <Group>
        <Section title="Identity" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="name"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="employee-name"
                  label="Name"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('name')}
                  autoCapitalize="words"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            {create ? (
              <Controller
                control={control}
                name="staff_id"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="employee-staff-id"
                    label="Staff ID"
                    value={field.value}
                    onChange={(text) => field.onChange(text.toUpperCase())}
                    onBlur={() => {
                      field.onBlur();
                      void runCheck('staff_id');
                    }}
                    error={errorOf('staff_id') ?? takenMessage('staff_id', field.value)}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    autoComplete="off"
                    textContentType="none"
                  />
                )}
              />
            ) : (
              <Controller
                control={control}
                name="staff_id"
                render={({ field }) => (
                  <Field
                    testID="employee-staff-id"
                    label="Staff ID"
                    value={field.value}
                    onChange={() => undefined}
                    disabled
                    hint="The staff ID can't be changed here."
                  />
                )}
              />
            )}
            <Controller
              control={control}
              name="gender"
              render={({ field }) => (
                <View style={{ paddingBottom: space.xs }}>
                  <FormLabel>Gender</FormLabel>
                  <Segmented
                    testID="employee-gender"
                    accessibilityLabel="Gender"
                    options={GENDERS}
                    value={field.value}
                    onChange={field.onChange}
                  />
                  <InlineError message={errorOf('gender')} />
                </View>
              )}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Contact" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="email"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="employee-email"
                  label="Email"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={() => {
                    field.onBlur();
                    void runCheck('email');
                  }}
                  error={errorOf('email') ?? takenMessage('email', field.value)}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="phone_number"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="employee-phone"
                  label="Phone number"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={() => {
                    field.onBlur();
                    void runCheck('phone_number');
                  }}
                  error={errorOf('phone_number') ?? takenMessage('phone_number', field.value)}
                  keyboardType="phone-pad"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
          </Card>
        </Section>
      </Group>

      {fields.department || fields.role || fields.position || fields.status ? (
        <Group>
          <Section title="Work" variant="small">
            {fields.department || fields.role ? (
              <Card separatorInset={16}>
                {fields.department ? (
                  <Controller
                    control={control}
                    name="department"
                    render={({ field }) => (
                      <ChoiceRow
                        testID="employee-department"
                        label="Department"
                        value={field.value}
                        options={options.departments}
                        onChange={field.onChange}
                        error={errorOf('department')}
                      />
                    )}
                  />
                ) : null}
                {fields.role ? (
                  <Controller
                    control={control}
                    name="role"
                    render={({ field }) => (
                      <ChoiceRow
                        testID="employee-role"
                        label="Role"
                        value={field.value}
                        options={roles}
                        onChange={field.onChange}
                        error={errorOf('role')}
                      />
                    )}
                  />
                ) : null}
              </Card>
            ) : null}
            {fields.position || fields.status ? (
              <Card padded style={{ marginTop: fields.department || fields.role ? space.md : 0 }}>
                {fields.position ? (
                  <Controller
                    control={control}
                    name="position"
                    render={({ field }) => (
                      <Field
                        ref={field.ref}
                        testID="employee-position"
                        label="Position"
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        error={errorOf('position')}
                        hint={mode === 'hod' ? 'Required' : undefined}
                        autoCapitalize="words"
                        autoComplete="off"
                        textContentType="none"
                      />
                    )}
                  />
                ) : null}
                {fields.status ? (
                  <Controller
                    control={control}
                    name="status"
                    render={({ field }) => (
                      <View>
                        <FormLabel>Status</FormLabel>
                        <Segmented
                          testID="employee-status"
                          accessibilityLabel="Status"
                          options={STATUSES}
                          value={field.value}
                          onChange={field.onChange}
                        />
                        <InlineError message={errorOf('status')} />
                      </View>
                    )}
                  />
                ) : null}
              </Card>
            ) : null}
          </Section>
        </Group>
      ) : null}

      <Group>
        <Section title="Dates" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="birth_date"
              render={({ field }) => (
                <DateField
                  ref={field.ref}
                  testID="employee-birth-date"
                  label="Birth date"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('birth_date')}
                />
              )}
            />
            <Controller
              control={control}
              name="join_date"
              render={({ field }) => (
                <DateField
                  ref={field.ref}
                  testID="employee-join-date"
                  label="Join date"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('join_date')}
                />
              )}
            />
          </Card>
        </Section>
      </Group>

      {fields.documents ? (
        <Group>
          <Section title="Documents" variant="small">
            <Card padded>
              <Controller
                control={control}
                name="id_no"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="employee-id-no"
                    label="ID number"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('id_no')}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    autoComplete="off"
                    textContentType="none"
                  />
                )}
              />
              <Controller
                control={control}
                name="passport_no"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="employee-passport-no"
                    label="Passport number"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('passport_no')}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    autoComplete="off"
                    textContentType="none"
                  />
                )}
              />
              <Controller
                control={control}
                name="passport_exp_date"
                render={({ field }) => (
                  <DateField
                    ref={field.ref}
                    testID="employee-passport-expiry"
                    label="Passport expiry"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('passport_exp_date')}
                  />
                )}
              />
              <Controller
                control={control}
                name="work_permit_exp_date"
                render={({ field }) => (
                  <DateField
                    ref={field.ref}
                    testID="employee-permit-expiry"
                    label="Work permit expiry"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('work_permit_exp_date')}
                  />
                )}
              />
            </Card>
          </Section>
        </Group>
      ) : null}

      {fields.flags && options.flags.length > 0 ? (
        <Group footer="What each switch lets the person do is decided by the portal.">
          <Section title="Permissions" variant="small">
            <Controller
              control={control}
              name="flags"
              render={({ field }) => (
                <>
                  <FlagSwitches
                    flags={options.flags}
                    value={field.value}
                    onChange={(key, next) => field.onChange({ ...field.value, [key]: next })}
                    disabled={disabled}
                  />
                  <InlineError message={errorOf('flags')} />
                </>
              )}
            />
          </Section>
        </Group>
      ) : null}

      <Group>
        {banner ? <Banner tone="danger" title={banner} style={{ marginBottom: space.md }} testID="employee-form-banner" /> : null}
        {disabled ? (
          <Text role="caption" tone="muted" style={{ paddingBottom: space.sm }} testID="employee-form-offline">
            You&apos;re offline. Connect to save changes.
          </Text>
        ) : null}
        <Button
          testID="employee-form-submit"
          label={submitLabel ?? (create ? 'Add employee' : 'Save changes')}
          loading={formState.isSubmitting}
          loadingLabel="Saving"
          disabled={disabled}
          onPress={() => void submit()}
          block
        />
      </Group>
    </View>
  );
}
