import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { isApiError } from '@/lib/api';
import { Button, Card, Pill, Row, Skeleton, haptic, toast, useTheme } from '@/ui';

import { sendEmailVerification, type Profile } from '../api';
import { describeFailure, formatClock, formatPhone, retryWait } from './format';
import { useAfterWrite, useCountdown, useMountedRef, whenOnline } from './hooks';

/** A ref to the row or button that opened a sheet, so screen reader focus goes back to it when the sheet closes. */
export type ContactOpener = React.RefObject<View | null>;

/** Which way the phone sheet opens: change the number, verify the saved one (the code is sent at once), or enter the code of a waiting change. */
export type PhoneMode = 'change' | 'verify' | 'enter';

/** The server allows one verification mail a minute; the button counts down from 0:59 after one has gone. */
export const LINK_WAIT_SECONDS = 59;

export interface ContactCardProps {
  profile: Profile;
  /** Offline: every control is dimmed and the cached values stay readable. */
  offline: boolean;
  /** Opens the phone sheet; `opener` is the control that was pressed. */
  onPhone: (mode: PhoneMode, opener: ContactOpener) => void;
  /** Opens the e-mail sheet; `opener` is the row that was pressed. */
  onEmail: (opener: ContactOpener) => void;
}

/** The icon column of a row is 36 pt wide in a 16 pt gutter plus the 12 pt gap: buttons under a row start where its text does. */
const TEXT_INSET = 64;

/**
 * The CONTACT card of the full profile (mockup phone 13): the only editable part and the only part with a state. Each row says its
 * state as an icon and a word (Verified, Unverified, Link sent), and a row that needs an action has a real button under it, never
 * nested in the row, so VoiceOver reaches the action without opening the row.
 *
 *  - Phone: the saved number with its pill; "Verify" for an unverified saved number (the code goes to WhatsApp at once); for a
 *    number change that waits for its code (`pending_phone`) the new number, "Not checked yet · messages still go to <old>" and
 *    "Enter code". With no number at all: "Add a phone number".
 *  - Email: the address with its pill, and "Send verification link" while it is unverified, which counts down 0:59 after a send.
 */
export function ContactCard({ profile, offline, onPhone, onEmail }: ContactCardProps) {
  return (
    <Card testID="contact-card">
      <PhoneBlock profile={profile} offline={offline} onPhone={onPhone} />
      <EmailBlock key={profile.user.email ?? 'none'} profile={profile} offline={offline} onEmail={onEmail} />
    </Card>
  );
}

function ActionArea({ children }: { children: React.ReactNode }) {
  return <View style={{ alignItems: 'flex-start', paddingStart: TEXT_INSET, paddingEnd: 16, paddingBottom: 12, gap: 4 }}>{children}</View>;
}

function PhoneBlock({ profile, offline, onPhone }: Pick<ContactCardProps, 'profile' | 'offline' | 'onPhone'>) {
  const { pendingPhone } = profile;
  const saved = profile.user.phoneNumber;
  const verified = profile.verification.phoneVerified;
  const rowRef = useRef<View>(null);
  const actionRef = useRef<View>(null);

  if (pendingPhone) {
    const stillGoingTo = saved ? `messages still go to ${formatPhone(saved)}` : 'no WhatsApp messages until it is checked';
    return (
      <View testID="phone-block">
        <Row
          ref={rowRef}
          testID="phone-row"
          icon="msg"
          title={formatPhone(pendingPhone.masked)}
          subtitle={`Not checked yet · ${stillGoingTo}`}
          trailing={<Pill label="Unverified" icon="alert" tone="coral" />}
          disabled={offline}
          onPress={() => onPhone('enter', rowRef)}
          accessibilityLabel={`Phone ${formatPhone(pendingPhone.masked)}, unverified. Not checked yet, ${stillGoingTo}. Enter the code.`}
        />
        <ActionArea>
          <Button
            ref={actionRef}
            testID="phone-enter-code"
            label="Enter code"
            variant="secondary"
            size="sm"
            disabled={offline}
            onPress={() => onPhone('enter', actionRef)}
          />
        </ActionArea>
      </View>
    );
  }

  if (!saved) {
    return (
      <View testID="phone-block">
        <Row
          ref={rowRef}
          testID="phone-row"
          icon="msg"
          title="Add a phone number"
          subtitle="So approvals can reach you on WhatsApp"
          disabled={offline}
          onPress={() => onPhone('change', rowRef)}
        />
      </View>
    );
  }

  return (
    <View testID="phone-block">
      <Row
        ref={rowRef}
        testID="phone-row"
        icon="msg"
        title={formatPhone(saved)}
        subtitle="Phone · WhatsApp messages go here"
        trailing={verified ? <Pill label="Verified" icon="check" tone="teal" /> : <Pill label="Unverified" icon="alert" tone="coral" />}
        disabled={offline}
        onPress={() => onPhone('change', rowRef)}
        accessibilityLabel={`Phone ${formatPhone(saved)}, ${verified ? 'verified' : 'unverified'}. Change number.`}
      />
      {verified ? null : (
        <ActionArea>
          <Button
            ref={actionRef}
            testID="phone-verify"
            label="Verify"
            variant="secondary"
            size="sm"
            disabled={offline}
            onPress={() => onPhone('verify', actionRef)}
          />
        </ActionArea>
      )}
    </View>
  );
}

/** The verification mail: what the button shows, and the countdown after a send. Exported for its own tests. */
export function useVerificationLink(verified: boolean) {
  const afterWrite = useAfterWrite();
  const mounted = useMountedRef();
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const countdown = useCountdown();
  const { start } = countdown;

  const send = useCallback(() => {
    whenOnline(async () => {
      if (busy.current) return;
      busy.current = true;
      setSending(true);
      try {
        await sendEmailVerification();
        haptic('success');
        toast({ message: 'Verification link sent. Check your email.' });
        setSent(true);
        start(LINK_WAIT_SECONDS);
      } catch (error) {
        const wait = retryWait(error);
        if (wait !== null) {
          // The server counted a mail a moment ago (also one sent by an address change): show its wait.
          setSent(true);
          start(wait);
          toast({ message: 'A link was sent a moment ago. Check your email.', tone: 'info' });
        } else if (isApiError(error) && error.status === 409 && error.reason === 'already_verified') {
          toast({ message: 'Your email is already verified.', tone: 'info' });
          void afterWrite();
        } else {
          toast({ message: describeFailure(error), tone: 'danger' });
        }
      } finally {
        busy.current = false;
        if (mounted.current) setSending(false);
      }
    });
  }, [afterWrite, mounted, start]);

  return { sent: sent && !verified, sending, left: verified ? 0 : countdown.left, send };
}

/** Keyed by the address in the card: a new address is a new verification, so the "Link sent" state and its countdown start afresh. */
function EmailBlock({ profile, offline, onEmail }: Pick<ContactCardProps, 'profile' | 'offline' | 'onEmail'>) {
  const email = profile.user.email;
  const verified = profile.verification.emailVerified;
  const link = useVerificationLink(verified);
  const rowRef = useRef<View>(null);
  const openEmail = () => onEmail(rowRef);

  if (!email) {
    return (
      <View testID="email-block">
        <Row ref={rowRef} testID="email-row" icon="mail" title="Add your email address" subtitle="Email" disabled={offline} onPress={openEmail} />
      </View>
    );
  }

  const pill = verified ? (
    <Pill label="Verified" icon="check" tone="teal" />
  ) : link.sent ? (
    <Pill label="Link sent" icon="clock" tone="sky" />
  ) : (
    <Pill label="Unverified" icon="alert" tone="coral" />
  );
  const state = verified ? 'verified' : link.sent ? 'link sent' : 'unverified';

  const waiting = link.left > 0;
  const label = waiting ? `Send again in ${formatClock(link.left)}` : link.sent ? 'Send again' : 'Send verification link';

  return (
    <View testID="email-block">
      <Row
        ref={rowRef}
        testID="email-row"
        icon="mail"
        title={email}
        subtitle="Email"
        trailing={pill}
        disabled={offline}
        onPress={openEmail}
        accessibilityLabel={`Email ${email}, ${state}. Change address.`}
      />
      {verified ? null : (
        <ActionArea>
          <Button
            testID="send-verification-link"
            label={label}
            variant="secondary"
            size="sm"
            disabled={offline || waiting}
            loading={link.sending}
            onPress={link.send}
          />
        </ActionArea>
      )}
    </View>
  );
}

/** The CONTACT card while the profile loads: two rows with their real height, so nothing jumps. */
export function ContactCardSkeleton() {
  const { space } = useTheme();
  return (
    <Card testID="contact-skeleton">
      {[0, 1].map((index) => (
        <View
          key={index}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Loading"
          accessibilityState={{ busy: true }}
          style={{ minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingStart: space.lg, paddingEnd: 14 }}
        >
          <Skeleton width={36} height={36} radius={11} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width={180} height={14} />
            <Skeleton width={120} height={12} />
          </View>
        </View>
      ))}
    </Card>
  );
}

