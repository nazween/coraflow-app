import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Avatar, Button, Card, CheckRow, ChipGroup, LinkButton, Row, SearchField, Sheet, Text, TextArea, useTheme, type SheetProps } from '@/ui';
import type { Person } from '@/features/workflow';

import { FILTER_LABELS } from '../format';
import { NOTES_MAX, isRequestStatus, manageFormSchema, updateBodyOf, updateIsEmpty, type ManageFormValues } from '../schemas';
import { REQUEST_STATUSES, type BuggyRequest, type UpdateBody } from '../types';

type OpenerRef = NonNullable<SheetProps['opener']>;

/** From this many people on, the assignee list gets a search field. */
export const SEARCH_FROM = 8;

export interface ManageSheetProps {
  visible: boolean;
  /** The person closed the sheet (swipe down, scrim, Close, back), or it was saved with nothing to change. Set `visible` to false here. */
  onClose: () => void;
  request: BuggyRequest;
  /** The people the request can be assigned to: `assignees` of the detail. Undefined until the detail has been read. */
  assignees?: readonly Person[];
  /** Save was pressed with something to change: send the update and close the sheet. */
  onSubmit: (body: UpdateBody, assignee: Person | null) => void;
  /** The control that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: OpenerRef;
  testID?: string;
}

const STATUS_OPTIONS = REQUEST_STATUSES.map((status) => ({ value: status, label: FILTER_LABELS[status] }));

interface FormProps extends Pick<ManageSheetProps, 'request' | 'assignees' | 'onSubmit' | 'onClose'> {
  testID: string;
}

/**
 * The manager's form, in two panes of one sheet: the status, the assignee and the notes; and the list of people the request can
 * be assigned to. A sheet opens one at a time and a second sheet would close this one, so choosing the assignee swaps the
 * content in place. It is mounted afresh every time the sheet opens (the owner keys it), so it always starts from the request.
 */
function ManageForm({ request, assignees, onSubmit, onClose, testID }: FormProps) {
  const { space } = useTheme();
  const form = useForm<ManageFormValues>({
    resolver: zodResolver(manageFormSchema),
    defaultValues: {
      status: isRequestStatus(request.status) ? request.status : 'pending',
      notes: request.notes ?? '',
    },
  });
  const [assignee, setAssignee] = useState<Person | null>(request.assigned_to);
  const [pane, setPane] = useState<'form' | 'assignee'>('form');
  const [query, setQuery] = useState('');

  const people = useMemo(() => {
    const text = query.trim().toLowerCase();
    const all = assignees ?? [];
    return text === '' ? all : all.filter((person) => `${person.name} ${person.position ?? ''} ${person.staff_id}`.toLowerCase().includes(text));
  }, [assignees, query]);

  const save = form.handleSubmit((values) => {
    const body = updateBodyOf(values, request, assignee);
    if (updateIsEmpty(body, request)) {
      onClose();
      return;
    }
    onSubmit(body, assignee);
  });

  if (pane === 'assignee') {
    return (
      <View testID={`${testID}-assignees`} style={{ gap: space.sm, paddingBottom: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <LinkButton testID={`${testID}-assignees-back`} label="Back" size="sm" accessibilityHint="Goes back to the request" onPress={() => setPane('form')} />
          <Text role="section" tone="lagoon" accessibilityRole="header">
            Assign to
          </Text>
          <View style={{ width: space.hit }} />
        </View>
        {(assignees?.length ?? 0) >= SEARCH_FROM ? (
          <SearchField testID={`${testID}-search`} value={query} onChange={setQuery} placeholder="Search by name" />
        ) : null}
        {people.length === 0 ? (
          <Text role="subhead" tone="muted" testID={`${testID}-none`}>
            {(assignees?.length ?? 0) === 0 ? 'There is nobody to assign this request to yet.' : 'Nobody matches that.'}
          </Text>
        ) : (
          <Card>
            {people.map((person) => (
              <CheckRow
                key={person.id ?? person.staff_id}
                testID={`${testID}-person-${person.id}`}
                label={person.name}
                description={person.position ?? undefined}
                leading={<Avatar name={person.name} uri={person.avatar_url} size={44} />}
                value={assignee?.id === person.id}
                onChange={() => {
                  setAssignee(person);
                  setPane('form');
                }}
                style={{ minHeight: 64, paddingHorizontal: space.lg }}
              />
            ))}
          </Card>
        )}
      </View>
    );
  }

  return (
    <View testID={testID} style={{ gap: space.md, paddingBottom: space.sm }}>
      <View style={{ gap: space.sm }}>
        <Text role="caption" tone="muted">
          Status
        </Text>
        <Controller
          control={form.control}
          name="status"
          render={({ field }) => (
            <ChipGroup
              testID={`${testID}-status`}
              accessibilityLabel="Status"
              options={STATUS_OPTIONS}
              value={field.value}
              onChange={(value) => field.onChange(value as ManageFormValues['status'])}
            />
          )}
        />
      </View>

      {assignees !== undefined ? (
        <Card>
          <Row
            testID={`${testID}-assignee`}
            icon="me"
            iconTone="sky"
            title="Assigned to"
            value={assignee ? assignee.name : 'Nobody yet'}
            accessibilityHint="Choose who works on this request"
            onPress={() => setPane('assignee')}
          />
        </Card>
      ) : null}

      <Controller
        control={form.control}
        name="notes"
        render={({ field, fieldState }) => (
          <TextArea
            testID={`${testID}-notes`}
            label="Notes"
            placeholder="Anything the requester should know."
            maxLength={NOTES_MAX}
            minHeight={88}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
          />
        )}
      />

      <Button testID={`${testID}-save`} label="Save" icon="check" block loading={form.formState.isSubmitting} onPress={() => void save()} />
    </View>
  );
}

/**
 * The manager's sheet (BUG-04, `can.manage`): the status, who the request is assigned to, and notes, with Save. It sends nothing
 * itself: it hands `onSubmit` the body of the update (only what changed) and the person chosen, and the screen puts it in the
 * outbox. A save that changes nothing just closes.
 */
export function ManageSheet({ visible, onClose, request, assignees, onSubmit, opener, testID = 'buggy-manage' }: ManageSheetProps) {
  // The form starts over each time the sheet opens: what was chosen for the last visit must not carry over. (State adjusted
  // while rendering, React's way to reset state when a value changes.)
  const [opening, setOpening] = useState(0);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setOpening((count) => count + 1);
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Update request" subtitle="The requester is told when the status or the assignee changes." opener={opener} detents={['fit', 'large']}>
      <ManageForm key={opening} request={request} assignees={assignees} onSubmit={onSubmit} onClose={onClose} testID={testID} />
    </Sheet>
  );
}
