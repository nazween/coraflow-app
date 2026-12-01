import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError, newIdempotencyKey } from '@/lib/api';
import { discardPicked, formatBytes, type DownloadProgress, type PickedFile } from '@/lib/files';
import { useCan } from '@/lib/modules';
import { NEEDS_CONNECTION_MESSAGE, requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  Banner,
  Button,
  Card,
  ForbiddenState,
  NavBar,
  ProgressBar,
  Row,
  Screen,
  Text,
  errorSentence,
  haptic,
  toast,
  useTheme,
} from '@/ui';

import { ACTIVITY_HOME, useGoBack } from '../../hooks';
import { afterWriteKeys } from '../../keys';
import { downloadTemplate, uploadImport } from '../api';
import { FailureList } from '../components/FailureList';
import { chooseImportFile } from '../importFile';
import type { ImportResult } from '../types';

export const IMPORTED_MESSAGE = 'Activities imported.';
export const TEMPLATE_FAILED_MESSAGE = "We couldn't get the template. Try again.";
export const NO_SHARE_MESSAGE = "This phone can't share files.";
export const IMPORT_NEEDS_CONNECTION = 'Importing needs a connection';

/** The columns of the file, in the order of the template: what each one holds. */
export const IMPORT_COLUMNS: readonly { name: string; help: string }[] = [
  { name: 'id', help: 'Leave this empty. New activities get their own number.' },
  { name: 'title', help: 'Required. Up to 120 characters.' },
  { name: 'date', help: 'Required. Year, month, day, like 2026-11-24.' },
  { name: 'start_time', help: 'Optional. 24-hour time, like 19:00.' },
  { name: 'end_time', help: 'Optional. 24-hour time, like 21:00.' },
  { name: 'is_all_day', help: 'Write 1, yes or true for an all-day activity. Leave empty for one with times.' },
  { name: 'location', help: 'Optional. Up to 255 characters.' },
  { name: 'description', help: 'Optional.' },
];

type Phase =
  | { name: 'idle' }
  /** A file was chosen and checked. `key` is the Idempotency-Key of its upload, kept for a retry of the same file. */
  | { name: 'ready'; file: PickedFile; key: string }
  | { name: 'uploading'; file: PickedFile; key: string }
  /** The upload failed. `retryable` is true when sending the same file again may work (no connection, busy, a lost answer). */
  | { name: 'failed'; file: PickedFile; key: string; message: string; retryable: boolean }
  | { name: 'done'; result: ImportResult };

/** The sentence for a failed upload: the server's own sentence for the file when it gave one, else the plain one for the error. */
export function uploadFailure(error: unknown): { message: string; retryable: boolean } {
  if (isApiError(error)) {
    const fieldMessage = error.fields?.file?.find((line) => typeof line === 'string' && line.trim() !== '');
    return { message: fieldMessage ?? errorSentence(error), retryable: error.isRetryable() };
  }
  const message = (error as { message?: unknown } | null)?.message;
  return { message: typeof message === 'string' && message.trim() !== '' ? message : errorSentence(null), retryable: false };
}

/**
 * `/m/activity/import` (ACT-08, ACT-09): add many activities from a file. The screen explains the columns, gives the template, takes
 * a CSV or Excel file up to 20 MB (checked here before anything is sent), uploads it and says either "Activities imported." or which
 * rows failed and why. The rows that passed are saved even when others failed. It needs a connection and says so; only a person with
 * `activity.manage` sees it.
 */
export function ImportScreen() {
  const canManage = useCan('activity.manage');
  const goBack = useGoBack(ACTIVITY_HOME);
  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };
  if (!canManage) {
    return (
      <Screen testID="activity-import-screen" navBar={<NavBar title="Import activities" leading={back} />}>
        <ForbiddenState testID="activity-import-forbidden" />
      </Screen>
    );
  }
  return <Importer back={back} goBack={goBack} />;
}

interface ImporterProps {
  back: { icon: 'chev-l'; label: string; onPress: () => void };
  goBack: () => void;
}

function Importer({ back, goBack }: ImporterProps) {
  const { space } = useTheme();
  const client = useQueryClient();
  const online = useIsOnline();
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const [problem, setProblem] = useState<string | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templateProgress, setTemplateProgress] = useState<number | null>(null);
  const mounted = useRef(true);
  const sending = useRef(false);
  const downloading = useRef(false);
  // The copy of the chosen file in the cache folder: deleted when another file is chosen and when the screen goes.
  const held = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (held.current) discardPicked(held.current);
      held.current = null;
    };
  }, []);

  const hold = useCallback((uri: string | null) => {
    if (held.current && held.current !== uri) discardPicked(held.current);
    held.current = uri;
  }, []);

  const getTemplate = useCallback(() => {
    if (downloading.current) return;
    requireOnline(
      async () => {
        downloading.current = true;
        setTemplateBusy(true);
        setTemplateProgress(null);
        try {
          const result = await downloadTemplate({
            onProgress: (progress: DownloadProgress) => {
              if (mounted.current) setTemplateProgress(progress.fraction);
            },
          });
          if (result.shared) void haptic('success');
          else toast({ message: NO_SHARE_MESSAGE, tone: 'info' });
        } catch (error) {
          // A download cancelled by a sign-out ends with the code "aborted": nothing to say.
          if ((error as { code?: unknown } | null)?.code !== 'aborted') {
            const message = (error as { message?: unknown } | null)?.message;
            void haptic('error');
            toast({ message: typeof message === 'string' && message.trim() !== '' ? message : TEMPLATE_FAILED_MESSAGE, tone: 'danger' });
          }
        } finally {
          downloading.current = false;
          if (mounted.current) {
            setTemplateBusy(false);
            setTemplateProgress(null);
          }
        }
      },
      { toast, message: IMPORT_NEEDS_CONNECTION },
    );
  }, []);

  const choose = useCallback(async () => {
    if (sending.current) return;
    const chosen = await chooseImportFile();
    if (!mounted.current) {
      if ('file' in chosen) discardPicked(chosen.file.uri);
      return;
    }
    if ('canceled' in chosen) return;
    if ('problem' in chosen) {
      setProblem(chosen.problem);
      return;
    }
    setProblem(null);
    hold(chosen.file.uri);
    // A new file is a new import: its own key, so that it is never taken for a repeat of the last one.
    setPhase({ name: 'ready', file: chosen.file, key: newIdempotencyKey() });
  }, [hold]);

  const send = useCallback(
    (file: PickedFile, key: string) => {
      if (sending.current) return;
      requireOnline(
        async () => {
          sending.current = true;
          setPhase({ name: 'uploading', file, key });
          try {
            const result = await uploadImport(file, key);
            // Whatever the answer, the calendar may have changed (the rows that passed are saved): the lists read again.
            void invalidateForNotice(client, afterWriteKeys());
            if (mounted.current) {
              hold(null);
              setPhase({ name: 'done', result });
              void haptic(result.imported ? 'success' : 'warning');
            }
          } catch (error) {
            if (mounted.current) {
              const { message, retryable } = uploadFailure(error);
              setPhase({ name: 'failed', file, key, message, retryable });
              void haptic('error');
            }
          } finally {
            sending.current = false;
          }
        },
        { toast, message: IMPORT_NEEDS_CONNECTION },
      );
    },
    [client, hold],
  );

  const reset = useCallback(() => {
    hold(null);
    setProblem(null);
    setPhase({ name: 'idle' });
  }, [hold]);

  const busy = phase.name === 'uploading';
  const offlineBanner = !online ? (
    <Banner testID="activity-import-offline" tone="warn" title={IMPORT_NEEDS_CONNECTION} message="Connect to the internet to import a file." />
  ) : null;

  let action: React.ReactNode;
  switch (phase.name) {
    case 'idle':
      action = (
        <Button testID="activity-import-choose" label="Choose a file" icon="clip" block onPress={() => void choose()} />
      );
      break;
    case 'ready':
    case 'uploading':
    case 'failed':
      action = (
        <View style={{ gap: space.sm }}>
          <Card testID="activity-import-file">
            <Row
              title={phase.file.name}
              subtitle={phase.file.size > 0 ? formatBytes(phase.file.size) : undefined}
              icon="clip"
              chevron={false}
              accessibilityRole="text"
            />
          </Card>
          {phase.name === 'failed' ? (
            <Banner testID="activity-import-error" tone="danger" title="Couldn't import the file" message={phase.message} />
          ) : null}
          {phase.name === 'uploading' ? (
            <Text role="subhead" tone="muted" accessibilityLiveRegion="polite" testID="activity-import-uploading">
              {`Uploading ${phase.file.name}...`}
            </Text>
          ) : null}
          {phase.name !== 'failed' || phase.retryable ? (
            <Button
              testID="activity-import-send"
              label={phase.name === 'failed' ? 'Try again' : 'Import this file'}
              block
              loading={busy}
              loadingLabel="Uploading..."
              disabled={!online && !busy}
              accessibilityHint={!online ? NEEDS_CONNECTION_MESSAGE : undefined}
              onPress={() => send(phase.file, phase.key)}
            />
          ) : null}
          <Button
            testID="activity-import-another"
            label="Choose another file"
            variant="secondary"
            block
            disabled={busy}
            onPress={() => void choose()}
          />
        </View>
      );
      break;
    case 'done':
      action = (
        <View style={{ gap: space.md }}>
          {phase.result.imported ? (
            <Banner testID="activity-import-success" tone="ok" title={IMPORTED_MESSAGE} />
          ) : (
            <>
              <Banner
                testID="activity-import-partial"
                tone="warn"
                title={phase.result.failures.length === 1 ? '1 row could not be imported' : `${phase.result.failures.length} rows could not be imported`}
                message="The other rows were saved. Put only the rows below in a new file, fix them and import it."
              />
              <FailureList testID="activity-import-failures" failures={phase.result.failures} />
            </>
          )}
          <Button testID="activity-import-done" label="Back to activities" block onPress={goBack} />
          <Button testID="activity-import-again" label="Import another file" variant="secondary" block onPress={reset} />
        </View>
      );
      break;
  }

  return (
    <Screen testID="activity-import-screen" navBar={<NavBar title="Import activities" leading={back} />}>
      <View style={{ gap: space.md, paddingHorizontal: space.gutter, paddingBottom: space.xxl }}>
        {offlineBanner}
        <Text role="body" light testID="activity-import-intro">
          Fill in the template, save it as a CSV or Excel file, then choose it here. Each row of the file becomes one activity. The first row
          holds the column names.
        </Text>
        <Card testID="activity-import-columns" separatorInset={16}>
          {IMPORT_COLUMNS.map((column) => (
            <Row
              key={column.name}
              testID={`activity-import-column-${column.name}`}
              title={column.name}
              subtitle={column.help}
              chevron={false}
              accessibilityRole="text"
              accessibilityLabel={`${column.name}: ${column.help}`}
            />
          ))}
        </Card>
        <View style={{ gap: space.sm }}>
          <Button
            testID="activity-import-template"
            label="Get the template"
            icon="share"
            variant="secondary"
            block
            loading={templateBusy}
            loadingLabel="Preparing..."
            disabled={!online && !templateBusy}
            accessibilityHint={!online ? NEEDS_CONNECTION_MESSAGE : 'Opens the share sheet with a CSV file to fill in'}
            onPress={getTemplate}
          />
          {templateBusy && templateProgress !== null ? (
            <ProgressBar
              testID="activity-import-template-progress"
              value={templateProgress}
              height={4}
              accessibilityLabel="Getting the template"
              valueText={`${Math.round(templateProgress * 100)} percent`}
            />
          ) : null}
        </View>
        {problem !== null ? <Banner testID="activity-import-problem" tone="danger" title={problem} /> : null}
        {action}
      </View>
    </Screen>
  );
}
