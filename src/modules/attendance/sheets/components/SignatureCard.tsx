import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { SignaturePad, type SignaturePadHandle } from '@/features/opskit';
import { requireOnline } from '@/lib/net';
import { Banner, Button, Card, LinkButton, Text, haptic, toast, useTheme } from '@/ui';

import { MESSAGE_SIGNATURE_REQUIRED, type Sheet } from '../../schemas';
import { signatureFailureSentence } from '../format';

import { SignatureImage } from './SignatureImage';

export const NO_SIGNATURE_MESSAGE = 'Draw your signature first';

export interface SignatureCardProps {
  sheet: Sheet;
  /** Changes when the owner's signature was replaced, so the picture is loaded again. */
  version?: number;
  /** A finger is drawing: the screen stops scrolling while it is. */
  onDrawingChange?: (drawing: boolean) => void;
  /**
   * Saves a new staff signature (a PNG data URL) and answers null, or the sentence to show when it was refused. Only the owner of
   * a draft (`can.edit`) gets the "Sign again" action, and only when this is given.
   */
  onRedraw?: (signature: string) => Promise<string | null>;
  testID?: string;
}

/**
 * The signatures of a sheet: the staff signature that is placed in every working day, the HOD's once it is signed, and for the owner
 * of a draft "Sign again", which opens a pad in place (a pad needs a finger and the whole screen's scroll switched off, so it is not
 * in a sheet that closes on a downward swipe). The pictures are fetched with the person's own sign-in and never kept on disk.
 */
export function SignatureCard({ sheet, version = 0, onDrawingChange, onRedraw, testID = 'attendance-signature' }: SignatureCardProps) {
  const { space } = useTheme();
  const pad = useRef<SignaturePadHandle>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const owner = sheet.can.edit && onRedraw !== undefined;
  const name = sheet.name || sheet.owner?.name || '';

  const close = () => {
    setOpen(false);
    setProblem(null);
    onDrawingChange?.(false);
  };

  const save = async () => {
    if (saving || !onRedraw) return;
    let url: string | null | undefined;
    try {
      url = await pad.current?.toDataUrl();
    } catch (error) {
      // The pad could not make a picture of the drawing: its sentence goes under the pad, and nothing is sent.
      setProblem(signatureFailureSentence(error));
      return;
    }
    if (!url) {
      setProblem(MESSAGE_SIGNATURE_REQUIRED);
      return;
    }
    // Needs the server's word, so it is online only: the pad keeps the drawing while the phone is offline.
    if (!requireOnline(() => undefined, { toast })) return;
    setSaving(true);
    setProblem(null);
    try {
      const sentence = await onRedraw(url);
      if (sentence) {
        setProblem(sentence);
        return;
      }
      void haptic('success');
      close();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card padded testID={testID}>
      <View style={{ gap: space.md }}>
        <Text role="section" tone="lagoon" accessibilityRole="header">
          {sheet.can.edit ? 'Your signature' : 'Signatures'}
        </Text>

        {sheet.has_staff_signature ? (
          <View style={{ gap: space.xs }}>
            <SignatureImage testID={`${testID}-staff`} sheetId={sheet.id} which="staff" name={name} version={version} />
            <Text role="caption" tone="muted">
              {"Staff signature, placed in every working day's box"}
            </Text>
          </View>
        ) : (
          <Banner testID={`${testID}-missing`} tone="warn" title={owner ? NO_SIGNATURE_MESSAGE : 'There is no staff signature on this sheet'} />
        )}

        {sheet.has_hod_signature ? (
          <View style={{ gap: space.xs }}>
            <SignatureImage testID={`${testID}-hod`} sheetId={sheet.id} which="hod" name={sheet.approver?.name ?? 'the HOD'} />
            <Text role="caption" tone="muted">
              HOD signature
            </Text>
          </View>
        ) : null}

        {owner && !open ? (
          <Button
            testID={`${testID}-redraw`}
            variant="secondary"
            size="sm"
            icon="pencil"
            label={sheet.has_staff_signature ? 'Sign again' : 'Draw your signature'}
            onPress={() => setOpen(true)}
          />
        ) : null}

        {owner && open ? (
          <View testID={`${testID}-panel`} style={{ gap: space.md }}>
            <SignaturePad
              ref={pad}
              accessibilityLabel="New signature"
              onChange={(url) => {
                if (url !== null) setProblem(null);
              }}
              onDrawingChange={onDrawingChange}
            />
            {problem ? (
              <Text role="caption" tone="danger" accessibilityRole="alert" testID={`${testID}-problem`}>
                {problem}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <Button
                  testID={`${testID}-save`}
                  size="sm"
                  icon="check"
                  label="Save signature"
                  loading={saving}
                  loadingLabel="Saving"
                  onPress={() => void save()}
                  block
                />
              </View>
              <LinkButton testID={`${testID}-cancel`} size="sm" label="Cancel" onPress={close} />
            </View>
          </View>
        ) : null}
      </View>
    </Card>
  );
}
