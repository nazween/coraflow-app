/**
 * Report or edit an issue (task C-APP-AUD-03, acceptance 4): a sheet at the large detent with the fields of the website's Report issue
 * form: title, description, category, priority, location, assignee, due date and photos. Needs `audit.issues` (the caller decides
 * whether to offer it) and is online only.
 *
 * A photo is sent first (`POST /audit/upload`, type `issue_photo`, with no issue yet: the server gives it a row with no issue) and is
 * linked by `photo_ids` when the issue is saved, the way the website does it. The status is not a field of the form: it changes from the
 * issue itself.
 *
 * The form and the uploads live in this component, which stays mounted while the sheet is closed: the people picker is a sheet of its
 * own, and the kit keeps one sheet open at a time, so the form steps aside while the picker is open and comes back as it was.
 */
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';

import { DateField, PhotoStrip } from '@/features/opskit';
import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { ErrorState, Field, Row, Sheet, SkeletonRow, TextArea, Text, toast, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { AuditPersonPicker } from '../../core/pickers';
import { auditKeys } from '../../keys';
import type { AuditLocation, IssueSummary } from '../../schemas';
import { fetchLocations, saveIssue } from '../api';
import { issueLocationName } from '../format';
import { OFFLINE, refreshAfter, useKeptKey, useOnlineWrite } from '../hooks';
import { MAX_FORM_PHOTOS, useWorkPhotos } from '../photos';
import { TITLE_MAX, issueFormSchema, issuePayload, type IssueDetail, type IssueFormValues, type IssueSaveTarget } from '../schemas';
import { AssigneeRows, CATEGORY_CHIPS, FormBody, PRIORITY_CHIPS, SaveButton, isCategory } from './FormParts';
import { ChoiceList } from './StatusSheet';
import { FilterChips } from './WorkRow';

/** The inputs a 422's field messages can go under. */
const FIELDS = ['title', 'description', 'due_date'] as const;

export interface IssueFormSheetProps {
  visible: boolean;
  /** The issue being edited, or null to report one. */
  issue: IssueDetail | IssueSummary | null;
  onClose: () => void;
  /** The server saved it. */
  onSaved?: (id: number) => void;
  opener?: SheetProps['opener'];
  testID?: string;
}

function startingValues(issue: IssueDetail | IssueSummary | null): IssueFormValues {
  if (issue) {
    return {
      title: issue.title,
      description: issue.description ?? '',
      category: isCategory(issue.category) ? issue.category : 'other',
      priority: issue.priority,
      location_id: issue.location_id,
      assigned_to: issue.assigned_to,
      due_date: issue.due_date ?? '',
    };
  }
  // The website's form starts on Other and Medium.
  return { title: '', description: '', category: 'other', priority: 'medium', location_id: null, assigned_to: null, due_date: '' };
}

export function IssueFormSheet({ visible, issue, onClose, onSaved, opener, testID = 'audit-issue-form' }: IssueFormSheetProps) {
  const client = useQueryClient();
  const onlineWrite = useOnlineWrite();
  const { keyed, forget } = useKeptKey();
  const photos = useWorkPhotos('issue_photo');
  // Stable from render to render, so the effect that starts each opening again runs for an opening and for nothing else.
  const { discard: discardPhotos } = photos;
  const [picking, setPicking] = useState(false);
  const [step, setStep] = useState<'form' | 'location'>('form');
  const [assigneeName, setAssigneeName] = useState<string | null>(issue?.assigned_name ?? null);

  // The website's places, for the location step (the core's reader and key, so the home and the inspections share the answer). Read
  // only while the sheet is open: the form stays mounted while it is closed, also on the pages of a person who can never open it.
  const locations = useApiQuery<AuditLocation[], AuditMeta, AuditLocation[]>(auditKeys.locations(), ({ signal }) => fetchLocations(signal), {
    enabled: visible,
    select: (page) => page.data,
  });

  const form = useForm<IssueFormValues>({ resolver: zodResolver(issueFormSchema), defaultValues: startingValues(issue) });

  // The record as of the last render, read when the sheet opens and when it saves: the page it belongs to may read the issue again
  // while the form is open, and that must not start the form over.
  const latest = useRef(issue);
  useEffect(() => {
    latest.current = issue;
  }, [issue]);

  useEffect(() => {
    if (!visible) return;
    form.reset(startingValues(latest.current));
    discardPhotos();
    setAssigneeName(latest.current?.assigned_name ?? null);
    setPicking(false);
    setStep('form');
  }, [visible, form, discardPhotos]);

  const locationId = useWatch({ control: form.control, name: 'location_id' }) ?? null;
  const locationName = issueLocationName({ location_id: locationId, location_name: issue?.location_name ?? null }, locations.data ?? []);

  const { submit, busy } = useSubmit<[IssueFormValues], number | null, IssueFormValues>(
    async (values) => {
      const target: IssueSaveTarget = { id: latest.current?.id, photoIds: photos.ids };
      const payload = issuePayload(values, target);
      // Offline the guard says "Needs a connection" and this answers null: nothing else is shown and the form stays open.
      const id = await onlineWrite(() => keyed(payload, (key) => saveIssue(values, target, key)));
      if (id === OFFLINE) return null;
      // Saved: the same fields sent again are a new issue, under a new key.
      forget(payload);
      void refreshAfter(client, 'issue', id, 'updated');
      toast({ message: target.id !== undefined ? 'Issue saved' : 'Issue reported', tone: 'success' });
      return id;
    },
    { form, fieldOptions: { only: FIELDS } },
  );

  const save = form.handleSubmit(async (values) => {
    // Also when Save is pressed in the moment a photo fails: the photo would be lost.
    if (photos.uploading || photos.failed) return;
    const id = await submit(values);
    if (id === null || id === undefined) return;
    discardPhotos();
    onSaved?.(id);
    onClose();
  });

  const close = () => {
    discardPhotos();
    onClose();
  };

  let body: ReactNode;
  if (step === 'location') {
    if (locations.isError && locations.data === undefined) {
      body = <ErrorState testID={`${testID}-locations-error`} title="Couldn't load the places" error={locations.error as ErrorLike} onRetry={() => void locations.refetch()} retrying={locations.isRefetching} />;
    } else if (locations.data === undefined) {
      body = <SkeletonRow testID={`${testID}-locations-loading`} count={4} card />;
    } else {
      body = (
        <ChoiceList
          choices={[{ id: null, label: 'No location' }, ...locations.data.map((location) => ({ id: location.id, label: location.name }))]}
          chosen={locationId}
          onChoose={(choice) => {
            form.setValue('location_id', choice.id, { shouldDirty: true });
            setStep('form');
          }}
          searchPlaceholder="Search places"
          accessibilityLabel="Location"
          testID={`${testID}-locations`}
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
              placeholder="Brief description of the issue"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              maxLength={TITLE_MAX}
            />
          )}
        />
        <Controller
          control={form.control}
          name="description"
          render={({ field, fieldState }) => (
            <TextArea ref={field.ref} testID={`${testID}-description`} label="Description" placeholder="Provide details..." value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minHeight={80} />
          )}
        />
        <Text role="caption" tone="muted">
          Category
        </Text>
        <Controller
          control={form.control}
          name="category"
          render={({ field }) => <FilterChips options={CATEGORY_CHIPS} value={field.value} onChange={field.onChange} accessibilityLabel="Category" testID={`${testID}-category`} />}
        />
        <Text role="caption" tone="muted">
          Priority
        </Text>
        <Controller
          control={form.control}
          name="priority"
          render={({ field }) => <FilterChips options={PRIORITY_CHIPS} value={field.value} onChange={field.onChange} accessibilityLabel="Priority" testID={`${testID}-priority`} />}
        />
        <Row
          testID={`${testID}-location`}
          icon="pin"
          title="Location"
          value={locationName ?? 'None'}
          accessibilityLabel={`Location, ${locationName ?? 'None'}`}
          accessibilityHint="Choose where the issue is"
          onPress={() => setStep('location')}
        />
        <Controller
          control={form.control}
          name="assigned_to"
          render={({ field }) => (
            <AssigneeRows
              name={assigneeName}
              testID={`${testID}-assignee`}
              onPick={() => setPicking(true)}
              onClear={() => {
                field.onChange(null);
                setAssigneeName(null);
              }}
            />
          )}
        />
        <Controller
          control={form.control}
          name="due_date"
          render={({ field, fieldState }) => (
            <DateField testID={`${testID}-due`} label="Due date" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} clearable />
          )}
        />
        <PhotoStrip photos={photos.strip} onAdd={photos.add} onRemove={photos.remove} onRetry={photos.retry} max={MAX_FORM_PHOTOS} testID={`${testID}-photos`} />
        {photos.uploading ? (
          <Text role="caption" tone="muted" testID={`${testID}-uploading`}>
            Sending a photo...
          </Text>
        ) : null}
        {photos.failed && !photos.uploading ? (
          <Text role="caption" tone="danger" testID={`${testID}-photo-failed`}>
            A photo could not be sent. Retry it or remove it.
          </Text>
        ) : null}
        {/* Save waits for every photo: a failed one would be left out of photo_ids and its file removed with the form, without a word. */}
        <SaveButton label={issue ? 'Save changes' : 'Report issue'} loadingLabel="Saving..." working={busy} disabled={photos.uploading || photos.failed} onPress={() => void save()} testID={`${testID}-save`} />
      </FormBody>
    );
  }

  return (
    <>
      <Sheet visible={visible && !picking} onClose={close} title={step === 'location' ? 'Choose a location' : issue ? 'Edit issue' : 'Report issue'} detents={['large']} opener={opener}>
        {body}
      </Sheet>
      <AuditPersonPicker
        testID={`${testID}-picker`}
        visible={visible && picking}
        title="Assign to"
        onPick={(person) => {
          form.setValue('assigned_to', person.id, { shouldDirty: true });
          setAssigneeName(person.name);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    </>
  );
}
