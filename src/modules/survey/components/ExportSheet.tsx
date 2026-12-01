import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { requireOnline, useIsOnline } from '@/lib/net';
import { Banner, Button, Sheet, Text, errorSentence, haptic, toast, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import { shareExport } from '../api';

/** The warning above the download: what a small group in the file can give away. */
export const SMALL_GROUP_TITLE = 'Small groups can point to one person.';
export const SMALL_GROUP_MESSAGE =
  'The file shows every answer with its department, gender, level and tenure. Where only a few people answered, a row can be traced back to a colleague. Share it only with people who need it.';

export interface ExportSheetProps {
  visible: boolean;
  /** The round to export. */
  roundId: number;
  opener?: SheetProps['opener'];
  onClose: () => void;
}

/**
 * The export of one round: a warning about small groups first, then one button that downloads the Excel file from the
 * portal (with the person's own token, to the portal's own export route only) and opens the share sheet. The file lives in
 * the phone's cache folder just long enough to be shared and is deleted afterwards: nothing is kept on the phone. It needs a
 * connection, and a person who closes the sheet while it downloads cancels the transfer.
 */
export function ExportSheet({ visible, roundId, opener, onClose }: ExportSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Export to Excel" subtitle="One row for each answered form." detents={['fit']} opener={opener}>
      <ExportBody roundId={roundId} />
    </Sheet>
  );
}

function ExportBody({ roundId }: { roundId: number }) {
  const { space } = useTheme();
  const online = useIsOnline();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Closing the sheet while the file is coming cancels the transfer, and the file with it.
      controller.current?.abort();
    };
  }, []);

  const download = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const own = new AbortController();
    controller.current = own;
    try {
      const result = await shareExport(roundId, { signal: own.signal });
      if (mounted.current && !result.shared) {
        toast({ message: "This phone can't share files, so nothing was saved.", tone: 'info' });
      }
    } catch (error) {
      if (own.signal.aborted) return;
      haptic('error');
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    } finally {
      controller.current = null;
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <View testID="export-sheet" style={{ gap: space.lg }}>
      <Banner testID="export-warning" tone="warn" icon="alert" title={SMALL_GROUP_TITLE} message={SMALL_GROUP_MESSAGE} />
      <Button
        testID="export-download"
        label="Download Excel file"
        icon="share"
        loading={busy}
        loadingLabel="Downloading…"
        disabled={!online}
        block
        onPress={() => requireOnline(() => void download(), { toast })}
      />
      <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
        The file is not kept on this phone after you share it.
      </Text>
    </View>
  );
}
