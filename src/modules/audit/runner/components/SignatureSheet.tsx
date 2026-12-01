/**
 * Signing an inspection (task C-APP-AUD-02; acceptance 6): a sheet with the operations kit's SignaturePad. Save sends the
 * signature as a base64 PNG through the website's `save_signature`, online only: offline the sheet is not opened (the screen
 * says why), so a signature is never left waiting on the phone.
 */
import React, { useCallback, useRef, useState } from 'react';
import { ScrollView } from 'react-native';

import { SignaturePad, type SignaturePadHandle } from '@/features/opskit';
import { requireOnline } from '@/lib/net';
import { Button, Sheet, Text, errorSentence, toast, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import { saveSignature } from '../api';
import { noteWriteRefusal } from '../refusal';

export const SIGNATURE_OFFLINE_MESSAGE = 'You need a connection to save a signature. Your answers are kept on this phone.';
export const SIGNATURE_EMPTY_MESSAGE = 'Sign on the pad with one finger first.';
export const SIGNATURE_SAVED_MESSAGE = 'Signature saved.';

export interface SignatureSheetProps {
  visible: boolean;
  onClose: () => void;
  inspectionId: number;
  /** Who signs: the signed-in person's name, as the website's `signer_name`. */
  signerName: string;
  /** The address the server gives the signature. */
  onSaved: (url: string | null) => void;
  /** The server refused the inspection itself (locked, or gone): the runner shows its banner, or closes. */
  onRefused?: () => void;
  /** The button that opened the sheet, so a screen reader's focus goes back to it. */
  opener?: SheetProps['opener'];
  testID?: string;
}

export function SignatureSheet({ visible, onClose, inspectionId, signerName, onSaved, onRefused, opener, testID = 'audit-signature' }: SignatureSheetProps) {
  const theme = useTheme();
  const [drawing, setDrawing] = useState(false);
  const [signed, setSigned] = useState(false);
  const [busy, setBusy] = useState(false);
  const pad = useRef<SignaturePadHandle>(null);

  const save = useCallback(async (): Promise<void> => {
    if (busy) return;
    let dataUrl: string | null = null;
    try {
      dataUrl = (await pad.current?.toDataUrl()) ?? null;
    } catch (error) {
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
      return;
    }
    if (!dataUrl) {
      toast({ message: SIGNATURE_EMPTY_MESSAGE, tone: 'info' });
      return;
    }
    setBusy(true);
    try {
      onSaved(await saveSignature(inspectionId, dataUrl, { signer_name: signerName }));
      toast({ message: SIGNATURE_SAVED_MESSAGE, tone: 'success' });
      onClose();
    } catch (error) {
      // The sheet goes, so the runner's banner (locked) or its closing (gone) is seen.
      if (noteWriteRefusal('save_signature', inspectionId, error)) {
        onRefused?.();
        onClose();
        return;
      }
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }, [busy, inspectionId, onSaved, onRefused, onClose, signerName]);

  return (
    <Sheet visible={visible} onClose={onClose} title="Sign the inspection" subtitle={signerName} opener={opener}>
      <ScrollView scrollEnabled={!drawing} contentContainerStyle={{ gap: theme.space.md, paddingBottom: theme.space.md }} testID={`${testID}-scroll`}>
        <SignaturePad ref={pad} onChange={(url) => setSigned(url !== null)} onDrawingChange={setDrawing} testID={`${testID}-pad`} />
        <Button
          label="Save signature"
          icon="check"
          loading={busy}
          loadingLabel="Saving..."
          disabled={busy}
          block
          onPress={() => {
            // Asked again at the moment of the press: the sheet is not opened offline, but the phone may have gone since.
            requireOnline(() => void save(), { toast, message: SIGNATURE_OFFLINE_MESSAGE });
          }}
          testID={`${testID}-save`}
        />
        <Text role="caption" tone="muted" testID={`${testID}-state`}>
          {signed ? 'Signed. Save to send it.' : 'Nothing signed yet.'}
        </Text>
      </ScrollView>
    </Sheet>
  );
}
