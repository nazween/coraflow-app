/**
 * "Send report by e-mail" (task C-APP-AUD-02; acceptance 10): the form of the website's dialog in a sheet. The recipients, the
 * subject and the text are what the website offers: the template's saved e-mail template, else its own subject and text.
 * Sending is online only and asks first (`confirm()`): it is the one write whose effect leaves the portal.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { newIdempotencyKey } from '@/lib/api/idempotency';
import { requireOnline } from '@/lib/net';
import { useApiQuery } from '@/lib/query';
import { Button, Field, Icon, Sheet, TextArea, Text, confirm, errorSentence, toast, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { auditKeys } from '../../keys';
import type { Inspection } from '../../schemas';
import { fetchEmailTemplates, sendInspectionReport } from '../api';
import { emailDefaults, pdfFileName } from '../report';
import { sendReportSchema, splitRecipients, type EmailTemplate, type SendReportForm, type SentReport } from '../schemas';

export const SEND_LABEL = 'Send report';
export const CANCEL_LABEL = 'Cancel';
export const SEND_TITLE = 'Send this report by e-mail?';
export const SEND_OFFLINE_MESSAGE = 'You need a connection to send the report by e-mail.';
export const QUEUED_MESSAGE = 'The report is queued. It is being sent.';
export const QUEUED_UNKNOWN_MESSAGE = 'The report is queued, progress unknown.';
export const TO_HINT = 'Separate addresses with commas.';
export const MESSAGE_HINT = 'Optional.';

type EmailDefaults = ReturnType<typeof emailDefaults>;

/** The form's values from what the website offers. */
function formOf(defaults: EmailDefaults): SendReportForm {
  return { to: defaults.to.join(', '), subject: defaults.subject, message: defaults.message };
}

export interface SendReportSheetProps {
  visible: boolean;
  onClose: () => void;
  inspection: Inspection;
  /** The report was queued: the screen follows its progress with the token (or says so when a replay gave none). */
  onSent: (sent: SentReport, recipients: string[]) => void;
  /** The button that opened the sheet, so a screen reader's focus goes back to it. */
  opener?: SheetProps['opener'];
  testID?: string;
}

export function SendReportSheet({ visible, onClose, inspection, onSent, opener, testID = 'audit-send-report' }: SendReportSheetProps) {
  const theme = useTheme();
  const [sending, setSending] = useState(false);

  const templates = useApiQuery<EmailTemplate[], AuditMeta, EmailTemplate[]>(auditKeys.settings('email_templates'), ({ signal }) => fetchEmailTemplates(signal), {
    enabled: visible,
    select: (page) => page.data,
  });
  const saved = templates.data?.find((template) => template.template_id === inspection.template_id) ?? null;
  const defaults = useMemo(() => emailDefaults(inspection, saved), [inspection, saved]);

  const { control, reset, trigger, getValues } = useForm<SendReportForm>({ resolver: zodResolver(sendReportSchema), defaultValues: formOf(defaults) });
  // Reset when the sheet opens, and when the saved template arrives or changes. A refetch that only replaces the
  // inspection object must not wipe what the person typed.
  const savedStamp = saved ? `${String(saved.id)}\u0000${saved.recipients ?? ''}\u0000${saved.subject ?? ''}\u0000${saved.body ?? ''}` : '';
  const appliedStamp = useRef<string | null>(null);
  useEffect(() => {
    if (!visible) {
      appliedStamp.current = null;
      return;
    }
    if (appliedStamp.current === savedStamp) return;
    appliedStamp.current = savedStamp;
    reset(formOf(emailDefaults(inspection, saved)));
  }, [visible, savedStamp, inspection, saved, reset]);

  // One key for one attempt: reused when a lost answer (timeout, network, 5xx) is sent again with the same words,
  // and renewed after a 4xx or when the recipients, subject or message change. Created at the confirmed send.
  // Read only from the press handler: a function passed to handleSubmit is treated as running during render.
  const attempt = useRef<{ key: string; to: string; subject: string; message: string } | null>(null);

  /** The connection is asked first, while no question is open: the message can be read, and nothing is asked offline. */
  const start = (): void => {
    if (sending) return;
    requireOnline(() => {
      void (async () => {
        if (!(await trigger())) return;
        const { to, subject, message } = getValues();
        const recipients = splitRecipients(to);
        const yes = await confirm({ title: SEND_TITLE, message: `To ${recipients.join(', ')}. The PDF is attached.`, confirmLabel: 'Send' });
        if (!yes) return;
        const sentTo = recipients.join(', ');
        const current = attempt.current;
        const key = current && current.to === sentTo && current.subject === subject && current.message === message ? current.key : newIdempotencyKey();
        attempt.current = { key, to: sentTo, subject, message };
        setSending(true);
        try {
          const sent = await sendInspectionReport({ inspection_id: inspection.id, to: sentTo, subject, message }, key);
          attempt.current = null;
          onSent(sent, recipients);
          toast({ message: sent.token ? QUEUED_MESSAGE : QUEUED_UNKNOWN_MESSAGE, tone: 'success' });
          onClose();
        } catch (error) {
          const status = typeof error === 'object' && error !== null && 'status' in error ? (error as { status?: unknown }).status : null;
          if (typeof status === 'number' && status >= 400 && status < 500) attempt.current = null;
          toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
        } finally {
          setSending(false);
        }
      })();
    }, { toast, message: SEND_OFFLINE_MESSAGE });
  };

  const close = useCallback((): void => {
    if (!sending) onClose();
  }, [onClose, sending]);

  return (
    <Sheet visible={visible} onClose={close} title="Send report by e-mail" subtitle={inspection.title} opener={opener} dismissible={!sending}>
      <View style={{ gap: theme.space.md, paddingBottom: theme.space.sm }}>
        <Controller
          control={control}
          name="to"
          render={({ field, fieldState }) => (
            <Field
              label="To"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              hint={TO_HINT}
              error={fieldState.error?.message}
              placeholder="name@example.test"
              disabled={sending}
              testID={`${testID}-to`}
            />
          )}
        />
        <Controller
          control={control}
          name="subject"
          render={({ field, fieldState }) => (
            <Field label="Subject" value={field.value} onChange={field.onChange} onBlur={field.onBlur} placeholder="Report subject..." error={fieldState.error?.message} disabled={sending} testID={`${testID}-subject`} />
          )}
        />
        <Controller
          control={control}
          name="message"
          render={({ field }) => (
            <TextArea label="Message" hint={MESSAGE_HINT} value={field.value} onChange={field.onChange} onBlur={field.onBlur} placeholder="Add a message..." disabled={sending} minHeight={88} testID={`${testID}-message`} />
          )}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="copy" size={18} color={theme.color.coralInk} />
          <Text role="caption" tone="muted" style={{ flex: 1 }} testID={`${testID}-file`}>
            {`${pdfFileName(inspection.title, inspection.completed_at)} will be attached`}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: theme.space.sm }}>
          <Button label={CANCEL_LABEL} variant="secondary" disabled={sending} onPress={close} style={{ flex: 1 }} testID={`${testID}-cancel`} />
          <Button label={SEND_LABEL} icon="mail" loading={sending} loadingLabel="Sending..." onPress={start} style={{ flex: 1.45 }} testID={`${testID}-send`} />
        </View>
      </View>
    </Sheet>
  );
}
