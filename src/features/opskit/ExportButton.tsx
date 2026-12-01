import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { getAccessToken } from '@/lib/api';
// The query writer the API client itself uses (arrays as `k[]=`, booleans as 1 and 0). It is not in the barrel of @/lib/api.
import { serializeQuery } from '@/lib/api/query';
import type { QueryParams } from '@/lib/api';
import { downloadAndShare, type DownloadProgress } from '@/lib/files';
import { NEEDS_CONNECTION_MESSAGE, requireOnline, useIsOnline } from '@/lib/net';
import { Button, ProgressBar, haptic, toast, type ButtonSize, type ButtonVariant, type IconName } from '@/ui';

export const EXPORT_FAILED_MESSAGE = "We couldn't get the file. Try again.";
export const EXPORT_NO_SHARE_MESSAGE = "This phone can't share files.";
export const EXPORT_PREPARING_LABEL = 'Preparing...';

/** How a button looks: the three that read well next to other actions. Default "secondary". */
export type ExportTone = Extract<ButtonVariant, 'primary' | 'secondary' | 'tinted'>;

export interface ExportButtonProps {
  /** The words on the button, in sentence case: "Share as PDF", "Export to Excel". */
  label: string;
  /** The API path of the file, starting with a slash and relative to the API base: "/attendance-sheets/12/export". */
  path: string;
  /** Added to the path as the query string, written the way the API client writes one: `{format: 'pdf'}`. */
  query?: QueryParams;
  /** The name the file gets in the share sheet. The extension is added from `mime` when it is missing. */
  fileName: string;
  /** The MIME type of the file: "application/pdf", "text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet". */
  mime: string;
  /** The look of the button. Default "secondary"; use "primary" when the export is the main thing on the screen. */
  tone?: ExportTone;
  size?: ButtonSize;
  /** An icon before the label. Default the share icon. */
  icon?: IconName;
  /** Block the button for a reason of the screen's ("One PDF holds up to 40 sheets"). It is also disabled while offline. */
  disabled?: boolean;
  /** Full width of the parent. */
  block?: boolean;
  /** Called once the share sheet has been shown and closed (also when the person dismissed it). */
  onShared?: () => void;
  /** The title of the Android chooser. Default: the label. */
  title?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The sentence for a toast when a download failed: the server's own words, or ours when it said none. Null for a cancel. */
export function exportFailure(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return EXPORT_FAILED_MESSAGE;
  const { code, message } = error as { code?: unknown; message?: unknown };
  // Signing out or ending a shift cancels the download on purpose: nobody is there to read a toast.
  if (code === 'aborted') return null;
  return typeof message === 'string' && message.trim() !== '' ? message : EXPORT_FAILED_MESSAGE;
}

/** The path with the query string added, ready for `downloadAndShare` (a path that starts with a slash is read against the API base). */
export function exportUrl(path: string, query?: QueryParams): string {
  const rooted = path.startsWith('/') ? path : `/${path}`;
  const queryString = serializeQuery(query);
  if (queryString === '') return rooted;
  return `${rooted}${rooted.includes('?') ? '&' : '?'}${queryString}`;
}

/**
 * A button that downloads a file from the portal with the person's own sign-in, shows how far it is, and opens the share sheet
 * (PDF, Excel and CSV exports of every module). It does everything `downloadAndShare` does: the file is kept only until it has been
 * shared, never in a permanent folder, and a download that is cancelled by a sign-out is dropped silently.
 *
 *     <ExportButton label="Share as PDF" path={`/attendance-sheets/${id}/export`} query={{ format: 'pdf' }}
 *                   fileName={`Attendance ${period}.pdf`} mime="application/pdf" />
 *
 * While it works the button shows a spinner and "Preparing...", and a bar fills when the server says how large the file is. It
 * ignores a second press until the first has finished, so a double tap never starts two downloads, and it is dimmed while the phone
 * has no connection. A refusal or a failure is a toast with the server's own sentence ("One PDF can hold up to 40 sheets"); a
 * success is the share sheet and a success haptic. Exports are never retried by themselves: a PDF can take a while to make.
 */
export function ExportButton({
  label,
  path,
  query,
  fileName,
  mime,
  tone = 'secondary',
  size = 'sm',
  icon = 'share',
  disabled = false,
  block = false,
  onShared,
  title,
  style,
  testID = 'export-button',
}: ExportButtonProps) {
  const online = useIsOnline();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  const onSharedRef = useRef(onShared);

  useEffect(() => {
    onSharedRef.current = onShared;
  });
  // The running download, cancelled when the button leaves the screen: a slow export (a bulk PDF) must not open the share
  // sheet or show a failure toast on a screen the person has left. A cancelled download ends with code "aborted", which is silent.
  const download = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      download.current?.abort();
      download.current = null;
    };
  }, []);

  const start = useCallback(async () => {
    running.current = true;
    setBusy(true);
    setProgress(null);
    const controller = new AbortController();
    download.current = controller;
    try {
      const result = await downloadAndShare({
        url: exportUrl(path, query),
        fileName,
        mime,
        getToken: getAccessToken,
        title: title ?? label,
        signal: controller.signal,
        onProgress: (update: DownloadProgress) => {
          if (mounted.current) setProgress(update.fraction);
        },
      });
      if (result.shared) {
        void haptic('success');
        onSharedRef.current?.();
      } else {
        toast({ message: EXPORT_NO_SHARE_MESSAGE, tone: 'info' });
      }
    } catch (error) {
      const message = exportFailure(error);
      if (message !== null) {
        void haptic('error');
        toast({ message, tone: 'danger' });
      }
    } finally {
      running.current = false;
      if (download.current === controller) download.current = null;
      if (mounted.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  }, [path, query, fileName, mime, title, label]);

  const press = useCallback(() => {
    if (running.current) return;
    // The button is dimmed while offline; this asks again at the moment of the press, in case the phone just lost its connection.
    requireOnline(() => void start(), { toast });
  }, [start]);

  const dimmed = disabled || !online;

  return (
    <View style={[block ? { alignSelf: 'stretch' } : { alignSelf: 'flex-start' }, style]} testID={testID}>
      <Button
        label={label}
        variant={tone as ButtonVariant}
        size={size}
        icon={icon}
        block={block}
        loading={busy}
        loadingLabel={EXPORT_PREPARING_LABEL}
        disabled={dimmed && !busy}
        accessibilityHint={!online ? NEEDS_CONNECTION_MESSAGE : undefined}
        onPress={press}
        testID={`${testID}-button`}
      />
      {busy && progress !== null ? (
        <ProgressBar
          value={progress}
          height={4}
          accessibilityLabel={`${label}, downloading`}
          valueText={`${Math.round(progress * 100)} percent`}
          style={{ marginTop: 8 }}
          testID={`${testID}-progress`}
        />
      ) : null}
    </View>
  );
}
