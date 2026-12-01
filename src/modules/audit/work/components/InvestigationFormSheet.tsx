/**
 * Start or edit an investigation (task C-APP-AUD-03, acceptance 5): a sheet at the large detent with the fields of the website's New
 * investigation form: title, severity, linked issue, lead investigator, description, root cause category, root cause analysis and
 * resolution. Needs `audit.investigations` (the caller decides whether to offer it) and is online only.
 *
 * The status is not a field of the website's form: it moves one step at a time from the investigation itself.
 *
 * The form lives in this component, which stays mounted while the sheet is closed: the people picker is a sheet of its own, and the kit
 * keeps one sheet open at a time, so the form steps aside while the picker is open and comes back as it was.
 */
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';

import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { ErrorState, Field, Row, Sheet, SkeletonRow, Text, TextArea, toast, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { AuditPersonPicker } from '../../core/pickers';
import type { IssueSummary } from '../../schemas';
import { fetchIssues, saveInvestigation } from '../api';
import { issueStatusPill } from '../format';
import { OFFLINE, refreshAfter, useKeptKey, useOnlineWrite } from '../hooks';
import { workKeys } from '../keys';
import { TITLE_MAX, investigationFormSchema, investigationPayload, type Investigation, type InvestigationFormValues } from '../schemas';
import { FormBody, NO_CHOICE, PRIORITY_CHIPS, ROOT_CAUSE_CHIPS, SaveButton, isRootCause } from './FormParts';
import { ChoiceList } from './StatusSheet';
import { FilterChips } from './WorkRow';

/** The inputs a 422's field messages can go under. */
const FIELDS = ['title', 'description', 'root_cause_description', 'resolution'] as const;

export interface InvestigationFormSheetProps {
  visible: boolean;
  /** The investigation being edited, or null to start one. */
  investigation: Investigation | null;
  onClose: () => void;
  /** The server saved it. */
  onSaved?: (id: number) => void;
  opener?: SheetProps['opener'];
  testID?: string;
}

function startingValues(row: Investigation | null): InvestigationFormValues {
  if (row) {
    return {
      title: row.title,
      severity: row.severity,
      issue_id: row.issue_id,
      lead_user_id: row.lead_user_id,
      description: row.description ?? '',
      root_cause_category: isRootCause(row.root_cause_category) ? row.root_cause_category : null,
      root_cause_description: row.root_cause_description ?? '',
      resolution: row.resolution ?? '',
    };
  }
  // The website's form starts on Medium.
  return { title: '', severity: 'medium', issue_id: null, lead_user_id: null, description: '', root_cause_category: null, root_cause_description: '', resolution: '' };
}

export function InvestigationFormSheet({ visible, investigation, onClose, onSaved, opener, testID = 'audit-investigation-form' }: InvestigationFormSheetProps) {
  const client = useQueryClient();
  const onlineWrite = useOnlineWrite();
  const { keyed, forget } = useKeptKey();
  const [picking, setPicking] = useState(false);
  const [step, setStep] = useState<'form' | 'issue'>('form');
  const [leadName, setLeadName] = useState<string | null>(investigation?.lead_name ?? null);

  // Every issue, for the website's form's Linked issue step. Under a key of this form's, not the issues list's: the list keeps pages of
  // rows and this keeps one page, and two queries must never share a key with different data. Read only while the sheet is open: the
  // form stays mounted while it is closed, also on the pages of a person who can never open it.
  const issues = useApiQuery<IssueSummary[], AuditMeta, IssueSummary[]>(workKeys.issueChoices(), ({ signal }) => fetchIssues({ status: 'all', category: 'all' }, signal), {
    enabled: visible,
    select: (page) => page.data,
  });

  const form = useForm<InvestigationFormValues>({ resolver: zodResolver(investigationFormSchema), defaultValues: startingValues(investigation) });

  // The record as of the last render, read when the sheet opens and when it saves: the page it belongs to may read the investigation
  // again while the form is open, and that must not start the form over.
  const latest = useRef(investigation);
  useEffect(() => {
    latest.current = investigation;
  }, [investigation]);

  useEffect(() => {
    if (!visible) return;
    form.reset(startingValues(latest.current));
    setLeadName(latest.current?.lead_name ?? null);
    setPicking(false);
    setStep('form');
  }, [visible, form]);

  const issueId = useWatch({ control: form.control, name: 'issue_id' }) ?? null;
  const linkedTitle = issues.data?.find((candidate) => candidate.id === issueId)?.title ?? investigation?.issue_title ?? null;

  const { submit, busy } = useSubmit<[InvestigationFormValues], number | null, InvestigationFormValues>(
    async (values) => {
      const idBeingEdited = latest.current?.id;
      const payload = { ...investigationPayload(values), id: idBeingEdited };
      // Offline the guard says "Needs a connection" and this answers null: nothing else is shown and the form stays open.
      const id = await onlineWrite(() => keyed(payload, (key) => saveInvestigation(values, idBeingEdited, key)));
      if (id === OFFLINE) return null;
      // Saved: the same fields sent again from the list are a new investigation, under a new key.
      forget(payload);
      void refreshAfter(client, 'investigation', id, 'updated');
      toast({ message: idBeingEdited !== undefined ? 'Investigation saved' : 'Investigation started', tone: 'success' });
      return id;
    },
    { form, fieldOptions: { only: FIELDS } },
  );

  const save = form.handleSubmit(async (values) => {
    const id = await submit(values);
    if (id === null || id === undefined) return;
    onSaved?.(id);
    onClose();
  });

  let body: ReactNode;
  if (step === 'issue') {
    if (issues.isError && issues.data === undefined) {
      body = <ErrorState testID={`${testID}-issues-error`} title="Couldn't load the issues" error={issues.error as ErrorLike} onRetry={() => void issues.refetch()} retrying={issues.isRefetching} />;
    } else if (issues.data === undefined) {
      body = <SkeletonRow testID={`${testID}-issues-loading`} count={4} card />;
    } else {
      body = (
        <ChoiceList
          choices={[
            { id: null, label: 'None' },
            ...issues.data.map((issue) => ({ id: issue.id, label: issue.title, detail: issueStatusPill(issue.status).label })),
          ]}
          chosen={issueId}
          onChoose={(choice) => {
            form.setValue('issue_id', choice.id, { shouldDirty: true });
            setStep('form');
          }}
          searchPlaceholder="Search issues"
          accessibilityLabel="Linked issue"
          testID={`${testID}-issues`}
        />
      );
    }
  } else {
    body = (
      <FormBody testID={`${testID}-body`}>
        <Controller
          control={form.control}
          name="title"
          render={({ field, fieldState }) => (
            <Field
              ref={field.ref}
              testID={`${testID}-title`}
              label="Title"
              placeholder="Investigation title"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              maxLength={TITLE_MAX}
            />
          )}
        />
        <Text role="caption" tone="muted">
          Severity
        </Text>
        <Controller
          control={form.control}
          name="severity"
          render={({ field }) => <FilterChips options={PRIORITY_CHIPS} value={field.value} onChange={field.onChange} accessibilityLabel="Severity" testID={`${testID}-severity`} />}
        />
        <Row
          testID={`${testID}-issue`}
          icon="alert"
          title="Linked issue"
          value={linkedTitle ?? 'None'}
          accessibilityLabel={`Linked issue, ${linkedTitle ?? 'None'}`}
          accessibilityHint="Choose the issue this investigation looks into"
          onPress={() => setStep('issue')}
        />
        <Row
          testID={`${testID}-lead`}
          icon="people"
          title="Lead investigator"
          value={leadName ?? 'None'}
          accessibilityLabel={`Lead investigator, ${leadName ?? 'None'}`}
          accessibilityHint="Opens the list of people with an audit role"
          onPress={() => setPicking(true)}
        />
        <Controller
          control={form.control}
          name="description"
          render={({ field, fieldState }) => (
            <TextArea ref={field.ref} testID={`${testID}-description`} label="Description" placeholder="Incident details..." value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minHeight={80} />
          )}
        />
        <Text role="caption" tone="muted">
          Root cause category
        </Text>
        <Controller
          control={form.control}
          name="root_cause_category"
          render={({ field }) => (
            <FilterChips
              options={ROOT_CAUSE_CHIPS}
              value={field.value ?? NO_CHOICE}
              onChange={(value) => field.onChange(value === NO_CHOICE ? null : value)}
              accessibilityLabel="Root cause category"
              testID={`${testID}-root-cause-category`}
            />
          )}
        />
        <Controller
          control={form.control}
          name="root_cause_description"
          render={({ field, fieldState }) => (
            <TextArea ref={field.ref} testID={`${testID}-root-cause`} label="Root cause analysis" placeholder="Detailed root cause..." value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minHeight={80} />
          )}
        />
        <Controller
          control={form.control}
          name="resolution"
          render={({ field, fieldState }) => (
            <TextArea ref={field.ref} testID={`${testID}-resolution`} label="Resolution" placeholder="How resolved..." value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minHeight={80} />
          )}
        />
        <SaveButton label={investigation ? 'Save changes' : 'Start investigation'} loadingLabel="Saving..." working={busy} onPress={() => void save()} testID={`${testID}-save`} />
      </FormBody>
    );
  }

  return (
    <>
      <Sheet visible={visible && !picking} onClose={onClose} title={step === 'issue' ? 'Choose the linked issue' : investigation ? 'Edit investigation' : 'New investigation'} detents={['large']} opener={opener}>
        {body}
      </Sheet>
      <AuditPersonPicker
        testID={`${testID}-picker`}
        visible={visible && picking}
        source="users"
        title="Lead investigator"
        onPick={(person) => {
          form.setValue('lead_user_id', person.id, { shouldDirty: true });
          setLeadName(person.name);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    </>
  );
}
