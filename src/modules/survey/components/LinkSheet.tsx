import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { isApiError } from '@/lib/api';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
  Banner,
  Button,
  Pill,
  Sheet,
  Text,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import { deleteLink, isHasResponses, updateLink } from '../api';
import { copyLink, openInBrowser, shareLink } from '../linkActions';
import { linkNameSchema, type SurveyLink } from '../schemas';

import { OneFieldForm } from './OneFieldForm';

/**
 * A scanner reads a dark code on a light page in both colour schemes, so the plate behind the code is white and the code is
 * black even in dark mode (the same reason the gate pass QR card keeps its paper white). These are the only colours of the
 * module that do not come from the theme, and they must not.
 */
const QR_INK = '#000000';
const QR_PAPER = '#FFFFFF';
const QR_SIZE = 200;
const PLATE_PADDING = 12;

/** The sentence of the conflict the server answers when a link that has answers is deleted. */
export const HAS_ANSWERS_MESSAGE = 'This link already has answers. Close it instead.';

const SHARE_FAILED = "Couldn't open the share sheet. Try again.";

export interface LinkSheetProps {
  visible: boolean;
  /** The link to show, or null while the sheet is closed. It is read from the round's cache, so it follows renames and switches. */
  link: SurveyLink | null;
  /** Whether the round itself takes answers: a link answers only while both are open. */
  roundOpen: boolean;
  /** The control that opened the sheet; screen reader focus returns to it. */
  opener?: SheetProps['opener'];
  onClose: () => void;
  /** The link was renamed or closed: the screen refreshes the round. */
  onChanged: () => void;
  /** The link was deleted (or was already gone): the screen closes the sheet and refreshes the round. */
  onDeleted: (link: SurveyLink) => void;
}

/**
 * The sheet of one department link: its QR code, drawn on the phone from the address, and what to do with it. Copy link and
 * Share hand the address to the system share sheet; "Open in browser" hands it to the phone's browser; nothing else ever
 * receives it. Rename and Delete change the link on the portal and need a connection. Deleting a link that already has
 * answers is refused by the portal (409, reason `has_responses`) and the sheet says "This link already has answers. Close it
 * instead." with a button that closes the link.
 */
export function LinkSheet({ visible, link, roundOpen, opener, onClose, onChanged, onDeleted }: LinkSheetProps) {
  return (
    <Sheet
      visible={visible && link !== null}
      onClose={onClose}
      title={link?.name ?? 'Department link'}
      subtitle="People answer on this page in their own browser, without signing in."
      detents={['fit', 'large']}
      opener={opener}
    >
      {link ? <LinkSheetBody link={link} roundOpen={roundOpen} onChanged={onChanged} onDeleted={onDeleted} /> : null}
    </Sheet>
  );
}

interface BodyProps {
  link: SurveyLink;
  roundOpen: boolean;
  onChanged: () => void;
  onDeleted: (link: SurveyLink) => void;
}

function LinkSheetBody({ link, roundOpen, onChanged, onDeleted }: BodyProps) {
  const { radius, space } = useTheme();
  const online = useIsOnline();
  const [renaming, setRenaming] = useState(false);
  const [hasAnswers, setHasAnswers] = useState(false);
  const [busy, setBusy] = useState<'delete' | 'close' | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const accepting = link.is_open && roundOpen;

  const onCopy = async () => {
    if ((await copyLink(link.url)) === 'failed') toast({ message: SHARE_FAILED, tone: 'danger' });
  };
  const onShare = async () => {
    if ((await shareLink(link.name, link.url)) === 'failed') toast({ message: SHARE_FAILED, tone: 'danger' });
  };
  const onOpen = async () => {
    if (!(await openInBrowser(link.url))) toast({ message: "This phone couldn't open the link.", tone: 'danger' });
  };

  const closeLink = async () => {
    setBusy('close');
    try {
      await updateLink(link.id, { is_open: false });
      if (!mounted.current) return;
      setHasAnswers(false);
      toast({ message: `${link.name} is closed` });
      onChanged();
    } catch (error) {
      haptic('error');
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const askDelete = async () => {
    const sure = await confirm({
      title: `Delete ${link.name}?`,
      message: 'Its address and QR code stop working. This cannot be undone.',
      confirmLabel: 'Delete link',
      destructive: true,
    });
    if (!sure) return;
    setBusy('delete');
    try {
      await deleteLink(link.id);
      toast({ message: `Deleted ${link.name}` });
      onDeleted(link);
    } catch (error) {
      if (isHasResponses(error)) {
        haptic('error');
        if (mounted.current) setHasAnswers(true);
        return;
      }
      if (isApiError(error) && error.isNotFound()) {
        toast({ message: 'That link was already removed.', tone: 'info' });
        onDeleted(link);
        return;
      }
      haptic('error');
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  return (
    <View testID="link-sheet" style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center', gap: space.md }}>
        <View
          testID="link-qr"
          accessible
          accessibilityRole="image"
          accessibilityLabel={`QR code for the ${link.name} survey link`}
          style={{ backgroundColor: QR_PAPER, borderRadius: radius.card, padding: PLATE_PADDING }}
        >
          <QRCode value={link.url} size={QR_SIZE} color={QR_INK} backgroundColor={QR_PAPER} ecl="M" quietZone={4} />
        </View>
        <Pill
          testID="link-status"
          label={accepting ? 'Accepting answers' : link.is_open ? 'Round closed' : 'Link closed'}
          icon={accepting ? 'check-circle' : 'slash'}
          tone={accepting ? 'teal' : 'grey'}
        />
        <Text role="caption" tone="muted" selectable style={{ textAlign: 'center' }} testID="link-url">
          {link.url}
        </Text>
      </View>

      {hasAnswers ? (
        <Banner
          testID="link-has-answers"
          tone="warn"
          title={HAS_ANSWERS_MESSAGE}
          action={
            link.is_open
              ? {
                  label: 'Close link',
                  onPress: () => requireOnline(() => void closeLink(), { toast }),
                  loading: busy === 'close',
                  disabled: !online,
                }
              : undefined
          }
        />
      ) : null}

      {renaming ? (
        <View style={{ gap: space.sm }}>
          <OneFieldForm
            testID="link-rename-form"
            label="Department name"
            initial={link.name}
            submitLabel="Save name"
            requireChange
            rule={linkNameSchema}
            serverField="department_name"
            autoCapitalize="words"
            onRefused={(error) => {
              if (isApiError(error) && error.isNotFound()) {
                toast({ message: 'That link was already removed.', tone: 'info' });
                onDeleted(link);
                return true;
              }
              return false;
            }}
            onSubmit={async (name) => {
              await updateLink(link.id, { department_name: name });
              toast({ message: `Renamed to ${name}` });
              setRenaming(false);
              onChanged();
            }}
          />
          <Button testID="link-rename-cancel" label="Cancel" variant="secondary" block onPress={() => setRenaming(false)} />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Button
              testID="link-copy"
              label="Copy link"
              icon="copy"
              variant="secondary"
              size="sm"
              style={{ flex: 1 }}
              // No clipboard package in this build: copyLink() opens the share sheet, so the hint says what really happens.
              accessibilityHint="Opens the share sheet. Choose Copy there."
              onPress={() => void onCopy()}
            />
            <Button testID="link-share" label="Share" icon="share" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void onShare()} />
          </View>
          <Button
            testID="link-open-browser"
            label="Open in browser"
            icon="arrow-r"
            variant="tinted"
            size="sm"
            block
            accessibilityHint="Opens the survey page in your browser, outside CoraFlow"
            onPress={() => void onOpen()}
          />
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Button
              testID="link-rename"
              label="Rename"
              icon="pencil"
              variant="secondary"
              size="sm"
              style={{ flex: 1 }}
              disabled={!online || busy !== null}
              onPress={() => requireOnline(() => setRenaming(true), { toast })}
            />
            <Button
              testID="link-delete"
              label="Delete"
              variant="danger"
              size="sm"
              style={{ flex: 1 }}
              loading={busy === 'delete'}
              disabled={!online || busy !== null}
              onPress={() => requireOnline(() => void askDelete(), { toast })}
            />
          </View>
          <Text role="caption" tone="muted">
            A link that has answers cannot be deleted. Close it instead with its switch.
          </Text>
        </View>
      )}
    </View>
  );
}
