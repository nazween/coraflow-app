import React, { useMemo, useState } from 'react';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { View } from 'react-native';

import { FormScreen, useSubmit } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import type { OutboxEntry } from '@/lib/outbox';
import { Banner, Field, ForbiddenState, Group, Segmented, SkeletonRow, Text, TextArea, toast, useTheme } from '@/ui';

import { StateFrame } from '../components/StateFrame';
import { ACTIVE_REQUEST_SENTENCE, PRIORITY_LOOK } from '../format';
import {
  hasWaitingCreate,
  requestRoute,
  sentenceOfEntry,
  useDepartmentRequest,
  useGoBack,
  useOpen,
  usePendingItems,
  useRefusedEntry,
} from '../hooks';
import { dismissEntry, sendCreate, useBindBuggyClient } from '../outbox';
import { LOCATION_MAX, REASON_MAX, createBodyOf, requestFormSchema, valuesOfBody, type RequestFormValues } from '../schemas';
import { PRIORITIES } from '../types';

/** The names of the fields the server may put a 422 message on. */
export const FIELD_NAMES = ['reason', 'location', 'priority'] as const;

export interface NewRequestScreenProps {
  /** The id of a refused outbox entry: the form reopens with its values and the sentence (`/new?retry=<id>`). */
  retryId?: string;
}

const PRIORITY_OPTIONS = PRIORITIES.map((value) => ({ value, label: PRIORITY_LOOK[value].label }));

/**
 * A new maintenance request (BUG-02): the reason, where, and how urgent. "Send request" saves it on the phone (the outbox) and goes
 * back: the list shows it as a "Sending" row at once, and the maintenance team is told once, however many times the phone has to
 * try. Only a person with `buggy.request` gets here. When the person's department already has an open request the form says so
 * and cannot be sent; the server says the same (409) if the phone did not know. The same goes while a new request of this phone is
 * still on its way.
 */
export function NewRequestScreen({ retryId }: NewRequestScreenProps) {
  useBindBuggyClient();
  const mayAsk = useCan('buggy.request');
  const goBack = useGoBack();
  const refused = useRefusedEntry(retryId);

  if (!mayAsk) {
    return (
      <StateFrame title="Ask for maintenance" onBack={goBack} testID="buggy-form-forbidden-screen">
        <ForbiddenState testID="buggy-form-forbidden" />
      </StateFrame>
    );
  }
  // A refused request reopens with its values: wait for the outbox to be read, once.
  if (retryId !== undefined && !refused.loaded) {
    return (
      <StateFrame title="Ask for maintenance" onBack={goBack} testID="buggy-form-loading">
        <SkeletonRow testID="buggy-form-skeleton" count={3} leading="none" lines={2} card />
      </StateFrame>
    );
  }
  return <RequestForm key={refused.entry?.id ?? 'new'} entry={refused.entry} onClose={goBack} />;
}

interface FormProps {
  /** The refused request whose values the form shows again. */
  entry: OutboxEntry | null;
  onClose: () => void;
}

function RequestForm({ entry, onClose }: FormProps) {
  const client = useBindBuggyClient();
  const open = useOpen();
  const { space } = useTheme();
  const { request: openRequest } = useDepartmentRequest();
  const refusal = useMemo(() => (entry ? sentenceOfEntry(entry) : null), [entry]);
  const { items } = usePendingItems();
  // Once this form has sent its own request it closes: that request must not switch the form off and show the banner meanwhile.
  const [sent, setSent] = useState(false);
  const sending = !sent && hasWaitingCreate(items);

  const formApi: UseFormReturn<RequestFormValues> = useForm<RequestFormValues>({
    resolver: zodResolver(requestFormSchema),
    defaultValues: entry ? valuesOfBody(entry.body) : { reason: '', location: '', priority: 'normal' },
  });

  const { submit, busy } = useSubmit(
    async (values: RequestFormValues) => {
      const id = await sendCreate(client, createBodyOf(values));
      if (id === null) return;
      setSent(true);
      // The refused request this form came from is replaced by the new one.
      if (entry) await dismissEntry(entry.id);
      toast({ message: 'Saved. Sending your request.' });
      onClose();
    },
    { form: formApi, fieldOptions: { only: FIELD_NAMES } },
  );

  return (
    <FormScreen
      testID="buggy-form"
      title="Ask for maintenance"
      dirty={formApi.formState.isDirty}
      onClose={onClose}
      submitLabel="Send request"
      submitting={busy}
      submitDisabled={openRequest !== null || sending}
      onSubmit={formApi.handleSubmit(submit)}
      footnote="The maintenance team is told as soon as your request arrives."
    >
      {openRequest ? (
        <Group>
          <Banner
            testID="buggy-form-open-banner"
            tone="warn"
            icon="info"
            title={ACTIVE_REQUEST_SENTENCE}
            message="You can ask again once it is completed or cancelled."
            action={{ label: 'Open it', onPress: () => open(requestRoute(openRequest.id)) }}
          />
        </Group>
      ) : null}

      {sending && !busy && !openRequest ? (
        <Group>
          <Banner
            testID="buggy-form-sending-banner"
            tone="warn"
            icon="info"
            title="Your last request is still being sent."
            message="You can ask again once it has arrived."
          />
        </Group>
      ) : null}

      {refusal ? (
        <Group>
          <Banner testID="buggy-refused-banner" tone="danger" title="This request wasn't sent" message={refusal} />
        </Group>
      ) : null}

      <Group>
        <View style={{ gap: space.md }}>
          <Controller
            control={formApi.control}
            name="reason"
            render={({ field, fieldState }) => (
              <TextArea
                testID="buggy-reason"
                label="Reason"
                placeholder="What needs fixing, moving or collecting?"
                maxLength={REASON_MAX}
                minHeight={110}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                disabled={busy}
              />
            )}
          />
          <Controller
            control={formApi.control}
            name="location"
            render={({ field, fieldState }) => (
              <Field
                testID="buggy-location"
                label="Location (optional)"
                placeholder="Where is it?"
                maxLength={LOCATION_MAX}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                returnKeyType="done"
              />
            )}
          />
          <View style={{ gap: space.sm }}>
            <Text role="caption" tone="muted">
              Priority
            </Text>
            <Controller
              control={formApi.control}
              name="priority"
              render={({ field }) => (
                <Segmented
                  testID="buggy-priority"
                  accessibilityLabel="Priority"
                  options={PRIORITY_OPTIONS}
                  value={field.value}
                  onChange={(value) => field.onChange(value as RequestFormValues['priority'])}
                  disabled={busy}
                />
              )}
            />
          </View>
        </View>
      </Group>
    </FormScreen>
  );
}
