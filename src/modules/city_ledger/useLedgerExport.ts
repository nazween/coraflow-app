import { useCallback, useEffect, useRef, useState } from 'react';

import { getAccessToken } from '@/lib/api';
import { downloadAndShare } from '@/lib/files';
import { requireOnline } from '@/lib/net';
import { EXPORT_NO_SHARE_MESSAGE, exportFailure, exportUrl } from '@/features/opskit';
import { haptic, toast } from '@/ui';

import { exportRequest } from './api';
import type { ExportFormat } from './types';

/** The sentence of the toast while the file is being made. */
export const EXPORT_PREPARING = 'Preparing your export...';

/**
 * The export of the All staff ledger as Excel or CSV (CL-05). It does what the kit's ExportButton does (download with the person's own
 * sign-in, open the share sheet, play the success haptic, show the server's own sentence when it refuses), but starts from an action
 * sheet choice instead of a button, so it is a hook. It ignores a second request while one runs, asks for the connection at the
 * moment of the call, is never retried by itself, and cancels a running download when the screen goes away.
 */
export function useLedgerExport() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  const download = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      download.current?.abort();
      download.current = null;
    };
  }, []);

  const start = useCallback(async (month: string, format: ExportFormat) => {
    const request = exportRequest(month, format);
    running.current = true;
    setBusy(true);
    toast({ message: EXPORT_PREPARING, tone: 'info', duration: 2500 });
    const controller = new AbortController();
    download.current = controller;
    try {
      const result = await downloadAndShare({
        url: exportUrl(request.path, request.query),
        fileName: request.fileName,
        mime: request.mime,
        getToken: getAccessToken,
        title: 'City ledger',
        signal: controller.signal,
      });
      if (result.shared) {
        void haptic('success');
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
      if (mounted.current) setBusy(false);
    }
  }, []);

  /** Starts the export of a period; offline it says "Needs a connection" and sends nothing. */
  const run = useCallback(
    (month: string, format: ExportFormat) => {
      if (running.current) return;
      requireOnline(() => void start(month, format), { toast });
    },
    [start],
  );

  return { busy, run };
}
