import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { Banner, Button, Card, Field, Group, Section, Segmented, Stepper, Text, TextArea, useTheme } from '@/ui';

import {
  JOB_FORM_FIELDS,
  MAX_VACANCIES,
  SALARY_VISIBILITY_LABELS,
  SALARY_VISIBILITIES,
  buildJobFormSchema,
  emptyJobFormValues,
  type JobFormIntent,
  type JobFormValues,
  type JobOptions,
  type SalaryVisibility,
} from '../schemas';
import { ChoiceRow, FormLabel, InlineError } from './ChoiceRow';
import { DateField } from './DateField';

export interface JobFormProps {
  /** `create` (default) starts empty; `edit` starts from `initialValues`. */
  intent?: JobFormIntent;
  /** The pick lists: the departments the job can belong to. */
  options: JobOptions;
  /** The job's current values (edit). */
  initialValues?: JobFormValues;
  submitLabel?: string;
  /**
   * Called with the checked values. It may throw: an `ApiError` with field messages is put under the inputs it names, any
   * other error is shown as a message above the button. The button shows its spinner until this settles.
   */
  onSubmit: (values: JobFormValues) => void | Promise<void>;
  /** True while there is no connection: the button is disabled and says why. */
  disabled?: boolean;
  testID?: string;
}

const FORM_KEYS: ReadonlySet<string> = new Set(JOB_FORM_FIELDS);

const PAY_HINTS: Record<SalaryVisibility, string> = {
  visible: 'The pay range is shown on the careers page and in the feed.',
  hidden: 'No pay is shown.',
  negotiable: 'The pay is shown as "Negotiable".',
};

const VISIBILITY_OPTIONS = SALARY_VISIBILITIES.map((value) => ({ value, label: SALARY_VISIBILITY_LABELS[value] }));

/**
 * The new and edit form of a job, in groups: Basics, Pay, Dates, Description and Contact. It validates with zod before
 * anything is sent (`buildJobFormSchema`) and maps a 422 onto the inputs it names. It holds no request of its own: the
 * screen gives it `onSubmit`.
 */
export function JobForm({
  intent = 'create',
  options,
  initialValues,
  submitLabel,
  onSubmit,
  disabled = false,
  testID = 'job-form',
}: JobFormProps) {
  const { space } = useTheme();

  const defaults = useMemo<JobFormValues>(
    () => initialValues ?? emptyJobFormValues(),
    // The form starts from what it was given once; a later change of the job does not overwrite what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const schema = useMemo(() => buildJobFormSchema(), []);

  const { control, handleSubmit, setError, formState } = useForm<JobFormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const [banner, setBanner] = useState<string | null>(null);

  const submit = handleSubmit(async (values) => {
    setBanner(null);
    try {
      await onSubmit(values);
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fields).length > 0) {
        let unplaced = false;
        for (const [name, messages] of Object.entries(error.fields)) {
          if (FORM_KEYS.has(name) && messages[0]) setError(name as keyof JobFormValues, { type: 'server', message: messages[0] });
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

  const errorOf = (name: keyof JobFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  const visibility = useWatch({ control, name: 'salary_visibility' });
  const payHint = (SALARY_VISIBILITIES as readonly string[]).includes(visibility) ? PAY_HINTS[visibility as SalaryVisibility] : undefined;
  const create = intent === 'create';
  const textMinHeight = space.hit * 2;

  return (
    <View testID={testID}>
      <Group>
        <Section title="Basics" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="title"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="job-title"
                  label="Title"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('title')}
                  autoCapitalize="words"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
          </Card>
          <Card separatorInset={space.lg} style={{ marginTop: space.md }}>
            <Controller
              control={control}
              name="department"
              render={({ field }) => (
                <ChoiceRow
                  testID="job-department"
                  label="Department"
                  value={field.value}
                  options={options.departments}
                  onChange={field.onChange}
                  error={errorOf('department')}
                />
              )}
            />
          </Card>
          <Card padded style={{ marginTop: space.md }}>
            <Controller
              control={control}
              name="location"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="job-location"
                  label="Location"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('location')}
                  autoCapitalize="sentences"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="vacancies"
              render={({ field }) => (
                <View style={{ paddingBottom: space.md }}>
                  <FormLabel>Vacancies</FormLabel>
                  <Stepper
                    testID="job-vacancies"
                    label="vacancy"
                    value={field.value ?? 1}
                    onChange={field.onChange}
                    min={1}
                    max={MAX_VACANCIES}
                  />
                  <InlineError message={errorOf('vacancies')} />
                </View>
              )}
            />
            <Controller
              control={control}
              name="job_type"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="job-type"
                  label="Job type"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('job_type')}
                  hint="For example Full time, Part time or Contract"
                  autoCapitalize="sentences"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="experience"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="job-experience"
                  label="Experience"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('experience')}
                  autoCapitalize="sentences"
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="age"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="job-age"
                  label="Age"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('age')}
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Pay" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="salary_from"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="job-salary-from"
                  label="Salary from"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('salary_from')}
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="salary_to"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="job-salary-to"
                  label="Salary to"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('salary_to')}
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
            <Controller
              control={control}
              name="salary_visibility"
              render={({ field }) => (
                <View style={{ paddingBottom: space.xs }}>
                  <FormLabel>Pay shown</FormLabel>
                  <Segmented
                    testID="job-salary-visibility"
                    accessibilityLabel="Pay shown"
                    options={VISIBILITY_OPTIONS}
                    value={field.value}
                    onChange={field.onChange}
                  />
                  {errorOf('salary_visibility') ? (
                    <InlineError message={errorOf('salary_visibility')} />
                  ) : payHint ? (
                    <Text role="caption" tone="muted" style={{ paddingTop: space.xs }} testID="job-pay-hint">
                      {payHint}
                    </Text>
                  ) : null}
                </View>
              )}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Dates" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="start_date"
              render={({ field }) => (
                <DateField
                  ref={field.ref}
                  testID="job-start-date"
                  label="Start date"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('start_date')}
                />
              )}
            />
            <Controller
              control={control}
              name="expired_date"
              render={({ field }) => (
                <DateField
                  ref={field.ref}
                  testID="job-expiry-date"
                  label="Expiry date"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('expired_date')}
                />
              )}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Description" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="description"
              render={({ field }) => (
                <TextArea
                  ref={field.ref}
                  testID="job-description"
                  label="Description"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('description')}
                  minHeight={textMinHeight}
                  reserveHint
                />
              )}
            />
            <Controller
              control={control}
              name="requirements"
              render={({ field }) => (
                <TextArea
                  ref={field.ref}
                  testID="job-requirements"
                  label="Requirements"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('requirements')}
                  minHeight={textMinHeight}
                  reserveHint
                />
              )}
            />
            <Controller
              control={control}
              name="benefits"
              render={({ field }) => (
                <TextArea
                  ref={field.ref}
                  testID="job-benefits"
                  label="Benefits"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('benefits')}
                  minHeight={textMinHeight}
                  reserveHint
                />
              )}
            />
          </Card>
        </Section>
      </Group>

      <Group footer="Applicants write to this address. Leave it empty to keep the default one.">
        <Section title="Contact" variant="small">
          <Card padded>
            <Controller
              control={control}
              name="contact_email"
              render={({ field }) => (
                <Field
                  ref={field.ref}
                  testID="job-contact-email"
                  label="Contact email"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={errorOf('contact_email')}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  textContentType="none"
                />
              )}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        {banner ? <Banner tone="danger" title={banner} style={{ marginBottom: space.md }} testID="job-form-banner" /> : null}
        {disabled ? (
          <Text role="caption" tone="muted" style={{ paddingBottom: space.sm }} testID="job-form-offline">
            You&apos;re offline. Connect to save changes.
          </Text>
        ) : null}
        <Button
          testID="job-form-submit"
          label={submitLabel ?? (create ? 'Create job' : 'Save changes')}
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
