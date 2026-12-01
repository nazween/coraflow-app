/**
 * One e-mail template, or a new one (`id` null, route `new`). The body is plain text. Placeholders from the website
 * are listed under it. Save and delete need `audit.settings` and are online only.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { Button, Card, EmptyState, Field, ForbiddenState, Group, Row, Section, Sheet, Text, TextArea, confirm, toast, type SheetProps } from '@/ui';

import { useGoBack } from '../../core/hooks';
import { auditKeys } from '../../keys';
import type { TemplateSummary } from '../../schemas';
import { deleteEmailTemplate, fetchEmailTemplate, fetchTemplates, saveEmailTemplate } from '../api';
import { ChoiceRow, InsightFrame, LoadBlock } from '../components/Parts';
import { OFFLINE, useInsightAccess, useKeptKey, useOnlineWrite, useRefreshSettings } from '../hooks';
import { EMAIL_TEMPLATES_ROUTE } from '../routes';
import { EMAIL_PLACEHOLDERS, emailTemplatePayload, type EmailDraft, type EmailTemplate } from '../schemas';

const emailSchema = z.object({
  templateId: z.string().trim().min(1, 'Choose a template.'),
  name: z.string().trim().min(1, 'Enter a name.'),
  recipients: z.string(),
  subject: z.string(),
  body: z.string(),
});

type EmailValues = z.infer<typeof emailSchema>;

const FIELD_MAP = { template_id: 'templateId', name: 'name', recipients: 'recipients', subject: 'subject', body: 'body' } as const;

function valuesOf(template: EmailTemplate | null): EmailValues {
  return {
    templateId: template?.templateId ? String(template.templateId) : '',
    name: template?.name ?? '',
    recipients: template?.recipients ?? '',
    subject: template?.subject ?? '',
    body: template?.body ?? '',
  };
}

function Editor({ template, canWrite }: { template: EmailTemplate | null; canWrite: boolean }) {
  const goBack = useGoBack(EMAIL_TEMPLATES_ROUTE);
  const refresh = useRefreshSettings();
  const onlineWrite = useOnlineWrite();
  const { keyFor, forget } = useKeptKey();
  const [picking, setPicking] = useState(false);
  const templateRow = useRef<View>(null);
  const deleteButton = useRef<View>(null);
  const templates = useApiQuery(auditKeys.templates(), ({ signal }) => fetchTemplates(false, signal));
  const seed = JSON.stringify(valuesOf(template));
  const form = useForm<EmailValues>({ resolver: zodResolver(emailSchema), defaultValues: valuesOf(template) });
  const seen = useRef(seed);

  useEffect(() => {
    if (seen.current === seed) return;
    seen.current = seed;
    form.reset(JSON.parse(seed) as EmailValues);
  }, [seed, form]);

  const { submit, busy } = useSubmit<[EmailValues], number | null, EmailValues>(
    async (values) => {
      const draft: EmailDraft = values;
      const payload = emailTemplatePayload(draft, template?.id ?? null);
      const id = await onlineWrite(() => saveEmailTemplate(draft, template?.id ?? null, keyFor(payload)));
      if (id === OFFLINE) return null;
      forget(payload);
      await refresh();
      toast({ message: 'Email template saved', tone: 'success' });
      return id;
    },
    { form, fieldOptions: { map: FIELD_MAP, only: ['templateId', 'name', 'recipients', 'subject', 'body'] } },
  );

  const { submit: remove, busy: removing } = useSubmit<[], boolean>(async () => {
    if (!template) return false;
    const payload = { id: template.id };
    const result = await onlineWrite(() => deleteEmailTemplate(template.id, keyFor(payload)));
    if (result === OFFLINE) return false;
    forget(payload);
    await refresh();
    toast({ message: 'Email template deleted', tone: 'success' });
    return true;
  });

  const save = form.handleSubmit(async (values) => {
    const id = await submit(values);
    if (id === null || id === undefined) return;
    goBack();
  });

  const destroy = async () => {
    const yes = await confirm({
      title: 'Delete this email template?',
      message: 'Reports will no longer be able to use it.',
      confirmLabel: 'Delete',
      destructive: true,
      opener: deleteButton,
    });
    if (!yes) return;
    const done = await remove();
    if (done) goBack();
  };

  const chosenId = useWatch({ control: form.control, name: 'templateId' });
  const chosen = (templates.data?.data ?? []).find((item) => String(item.id) === chosenId);
  const templateLabel = chosen?.name ?? template?.templateName ?? (chosenId ? `Template ${chosenId}` : 'Choose');

  return (
      <Group testID="audit-email-form" footer={canWrite ? undefined : 'A manager can change this template.'}>
        <Section title={template ? template.name : 'New template'} variant="small" />
        <Card>
          <Controller
            control={form.control}
            name="templateId"
            render={({ field, fieldState }) => (
              <>
                <Row
                  ref={templateRow}
                  testID="audit-email-template"
                  title="Inspection template"
                  subtitle={fieldState.error?.message}
                  value={templateLabel}
                  chevron={canWrite}
                  onPress={canWrite ? () => setPicking(true) : undefined}
                  accessibilityLabel={`Inspection template, ${templateLabel}`}
                />
                <TemplateSheet
                  visible={picking}
                  opener={templateRow}
                  templates={templates.data?.data}
                  failed={templates.isError && templates.data === undefined}
                  selected={field.value}
                  onRetry={() => void templates.refetch()}
                  onClose={() => {
                    setPicking(false);
                    field.onBlur();
                  }}
                  onChoose={(id) => {
                    field.onChange(id);
                    setPicking(false);
                  }}
                />
              </>
            )}
          />
          <Controller control={form.control} name="name" render={({ field, fieldState }) => <Field testID="audit-email-name" label="Name" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />} />
          <Controller control={form.control} name="recipients" render={({ field, fieldState }) => <Field testID="audit-email-recipients" label="Recipients" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} hint="Separate addresses with a comma." />} />
          <Controller control={form.control} name="subject" render={({ field, fieldState }) => <Field testID="audit-email-subject" label="Subject" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />} />
          <Controller
            control={form.control}
            name="body"
            render={({ field, fieldState }) => (
              <TextArea testID="audit-email-body" label="Body" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} hint={`Placeholders: ${EMAIL_PLACEHOLDERS.join(', ')}`} />
            )}
          />
        </Card>
        {canWrite ? <Button testID="audit-email-save" label="Save email template" block loading={busy} onPress={() => void save()} style={{ marginTop: 12 }} /> : null}
        {canWrite && template ? <Button ref={deleteButton} testID="audit-email-delete" label="Delete email template" variant="danger" block loading={removing} onPress={() => void destroy()} style={{ marginTop: 8 }} /> : null}
      </Group>
  );
}

function TemplateSheet({
  visible,
  opener,
  templates,
  failed,
  selected,
  onRetry,
  onClose,
  onChoose,
}: {
  visible: boolean;
  opener: SheetProps['opener'];
  templates: TemplateSummary[] | undefined;
  failed: boolean;
  selected: string;
  onRetry: () => void;
  onClose: () => void;
  onChoose: (id: string) => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Inspection template" opener={opener}>
      {failed ? (
        <Text tone="muted">The templates could not be loaded.</Text>
      ) : (
        <Card>
          {(templates ?? []).map((item) => (
            <ChoiceRow key={item.id} testID={`audit-email-template-${item.id}`} label={item.name} selected={selected === String(item.id)} onPress={() => onChoose(String(item.id))} />
          ))}
        </Card>
      )}
      {failed ? <Button label="Try again" onPress={onRetry} /> : null}
    </Sheet>
  );
}

function Existing({ id, canWrite }: { id: number; canWrite: boolean }) {
  const template = useApiQuery(auditKeys.settings(`email_template:${id}`), ({ signal }) => fetchEmailTemplate(id, signal));
  return (
    <LoadBlock query={template} title="Couldn't load this email template" testID="audit-email-edit-load">
      {(row) => <Editor template={row} canWrite={canWrite} />}
    </LoadBlock>
  );
}

export function EmailTemplateScreen({ id }: { id: number | null | 'missing' }) {
  const access = useInsightAccess();
  const goBack = useGoBack(EMAIL_TEMPLATES_ROUTE);
  if (id === 'missing') {
    return (
      <InsightFrame title="Email template" onBack={goBack} testID="audit-email-edit">
        <Group>
          <EmptyState testID="audit-email-missing" icon="mail" tone="fill" title="Email template not found" message="This link does not open an email template." />
        </Group>
      </InsightFrame>
    );
  }
  const title = id === null ? 'New email template' : 'Email template';
  if (!access.access || (id === null && !access.settings)) {
    return (
      <InsightFrame title={title} onBack={goBack} testID="audit-email-edit">
        <Group>
          <ForbiddenState testID="audit-email-edit-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return (
    <InsightFrame title={title} testID="audit-email-edit" onBack={goBack}>
      {id === null ? <Editor template={null} canWrite /> : <Existing id={id} canWrite={access.settings} />}
    </InsightFrame>
  );
}
