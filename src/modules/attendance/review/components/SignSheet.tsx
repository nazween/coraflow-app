/**
 * The HOD's signature, in a large sheet: draw, clear, or use the last signature on file.
 * The screen confirms and sends. This sheet only gathers the drawing.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { SignaturePad, type SignaturePadHandle } from '@/features/opskit';
import { Button, Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { MESSAGE_SIGNATURE_REQUIRED } from '../../schemas';
import { signatureFailureSentence } from '../../sheets/format';
import type { SignBody } from '../api';

type OpenerRef = NonNullable<SheetProps['opener']>;

export interface SignSheetProps {
  visible: boolean;
  hasLast: boolean;
  busy: boolean;
  /** The server's sentence for the drawing, when the last send was refused. */
  error: string | null;
  opener?: OpenerRef;
  onClose: () => void;
  /** `asker` is the button in this sheet that asked, for the confirmation to give focus back to. */
  onSign: (body: SignBody, asker: OpenerRef) => void;
}

export function SignSheet({ visible, hasLast, busy, error, opener, onClose, onSign }: SignSheetProps) {
  const { space } = useTheme();
  const pad = useRef<SignaturePadHandle>(null);
  const signRef = useRef<View>(null);
  const lastRef = useRef<View>(null);
  const [local, setLocal] = useState<string | null>(null);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (!visible) setLocal(null);
  }
  const shown = local ?? error;

  const clear = () => {
    pad.current?.clear();
    setLocal(null);
  };

  const draw = async () => {
    if (busy) return;
    let url: string | null | undefined;
    try {
      url = await pad.current?.toDataUrl();
    } catch (caught) {
      setLocal(signatureFailureSentence(caught));
      return;
    }
    if (!url) {
      setLocal(MESSAGE_SIGNATURE_REQUIRED);
      return;
    }
    setLocal(null);
    onSign({ signature: url }, signRef);
  };

  const useLast = () => {
    if (busy) return;
    setLocal(null);
    onSign({ use_last: true }, lastRef);
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Sign this sheet"
      subtitle="Signing sends it to HR."
      detents={['large']}
      initialDetent="large"
      dismissible={!busy}
      opener={opener}
    >
      <View testID="attendance-review-sign" style={{ gap: space.lg }}>
        <Text role="subhead" tone="muted">
          Draw your signature with one finger, or use the one you signed with last time.
        </Text>
        <SignaturePad
          ref={pad}
          accessibilityLabel="Your signature as HOD"
          onChange={(url) => {
            if (url !== null) setLocal(null);
          }}
        />
        {shown ? (
          <Text role="caption" tone="danger" accessibilityRole="alert" testID="attendance-review-sign-error">
            {shown}
          </Text>
        ) : null}
        <Button
          testID="attendance-review-clear"
          label="Clear"
          accessibilityLabel="Clear signature"
          variant="secondary"
          block
          disabled={busy}
          onPress={clear}
        />
        <Button ref={signRef} testID="attendance-review-sign-submit" label="Sign" icon="pencil" block loading={busy} loadingLabel="Signing" onPress={() => void draw()} />
        {hasLast ? (
          <Button
            ref={lastRef}
            testID="attendance-review-use-last"
            label="Use my last signature"
            variant="secondary"
            block
            disabled={busy}
            onPress={useLast}
          />
        ) : null}
      </View>
    </Sheet>
  );
}
