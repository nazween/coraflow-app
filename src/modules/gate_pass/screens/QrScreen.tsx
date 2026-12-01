import React from 'react';
import { Share, View } from 'react-native';

import { QrCard } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Button,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  Section,
  SkeletonRow,
  Text,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { isForbiddenError, isNotFoundError, passRoute, useBindGatePassClient, useGoBack, usePass, useQrLinks } from '../hooks';
import type { FormLink, QrLinks } from '../schemas';

export const QR_TITLE = 'Receiver form codes';
export const NEEDS_CONNECTION_TITLE = 'A connection is needed';
export const NEEDS_CONNECTION_MESSAGE =
  'These codes are checked with the server each time, so they cannot be shown without a connection. Connect to the internet and open this screen again.';
export const NO_CODES_TITLE = 'No codes yet';
export const NO_CODES_MESSAGE =
  'The receiver form code appears here once Purchasing & Store, Finance and Security have all approved this gate pass. The code for the second form appears after the receiver has signed the first.';
export const ALL_SIGNED_TITLE = 'Both forms are signed';
export const ALL_SIGNED_MESSAGE = 'There is nothing left to scan for this gate pass.';
export const WAITING_TITLE = 'Receiver form signed';
export const WAITING_MESSAGE = 'The code for the items-received form is not ready yet. Pull down to check again.';

/** Which of the two forms is the one to show now: the first while it is unused, then the second. Null when there is none. */
export type CurrentForm = { kind: 'receiver' | 'items_received'; link: FormLink } | null;

export function currentForm(links: QrLinks): CurrentForm {
  if (links.receiver && !links.receiver.used) return { kind: 'receiver', link: links.receiver };
  if (links.items_received && !links.items_received.used) return { kind: 'items_received', link: links.items_received };
  return null;
}

export const FORM_TITLES = { receiver: 'Receiver form', items_received: 'Items-received form' } as const;
const FORM_CAPTIONS = {
  receiver: 'The person who takes the items scans this and signs the form.',
  items_received: 'The person who gets the items back scans this and signs the form.',
} as const;

export interface QrScreenProps {
  /** The pass's id, from the route. */
  id: string;
}

/**
 * `/m/gate_pass/{id}/qr`: the codes of the two forms the receiver signs on the website (GP-08). It asks the server when it
 * opens (the answer holds capability links, so it is never kept on the phone's disk) and shows the receiver form's code while
 * that form is unused, then the items-received form's code, each with "Share link". When neither code exists it says what has to
 * happen first; with no connection and nothing loaded it says a connection is needed.
 */
export function QrScreen({ id }: QrScreenProps) {
  const allowed = useCan('gate_pass.access');
  const goBack = useGoBack(passRoute(id));
  if (!allowed) {
    return (
      <Screen testID="gate-pass-qr-forbidden-screen" navBar={<NavBar title={QR_TITLE} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}>
        <ForbiddenState testID="gate-pass-qr-forbidden" />
      </Screen>
    );
  }
  return <Codes id={id} goBack={goBack} />;
}

function Codes({ id, goBack }: { id: string; goBack: () => void }) {
  useBindGatePassClient();
  const { space } = useTheme();
  const online = useIsOnline();
  const links = useQrLinks(id);
  const pass = usePass(id);
  const number = pass.data?.number ?? '';
  const name = number === '' ? 'this gate pass' : `gate pass ${number}`;
  // A refusal or a "not found" is final: links held from before are not shown for a pass that is gone or no longer open to the person.
  const gone = links.isError && (isForbiddenError(links.error) || isNotFoundError(links.error));
  const data = gone ? undefined : links.data;

  const share = (form: NonNullable<CurrentForm>) => {
    const title = FORM_TITLES[form.kind];
    // The link is shared as plain text. A person who dismisses the share sheet is not an error.
    void Share.share({ message: `${title} for ${name}: ${form.link.url}` }).catch(() => {
      toast({ message: "We couldn't open the share sheet.", tone: 'danger' });
    });
  };

  let body: React.ReactNode;
  if (data === undefined) {
    if (links.isError && isForbiddenError(links.error)) {
      body = <ForbiddenState testID="gate-pass-qr-forbidden" />;
    } else if (links.isError && isNotFoundError(links.error)) {
      body = <EmptyState testID="gate-pass-qr-missing" title="This gate pass isn't available" message="It may have been removed, or it is not one you can open." icon="gate" tone="sand" />;
    } else if (!online || links.fetchStatus === 'paused') {
      body = <EmptyState testID="gate-pass-qr-offline" title={NEEDS_CONNECTION_TITLE} message={NEEDS_CONNECTION_MESSAGE} icon="cloud-off" tone="sand" />;
    } else if (links.isError) {
      body = (
        <ErrorState
          testID="gate-pass-qr-error"
          title="Couldn't load the codes"
          error={links.error as ErrorLike}
          onRetry={() => void links.refetch()}
          retrying={links.isRefetching}
        />
      );
    } else {
      body = <SkeletonRow testID="gate-pass-qr-skeleton" count={2} leading="square" card />;
    }
  } else {
    const form = currentForm(data);
    if (form) {
      body = (
        <Section testID="gate-pass-qr-section" title={FORM_TITLES[form.kind]}>
          <View style={{ gap: space.lg, alignItems: 'center' }}>
            <QrCard
              testID={`gate-pass-qr-${form.kind}`}
              value={form.link.url}
              label={`${name}, ${FORM_TITLES[form.kind].toLowerCase()}`}
              caption={FORM_CAPTIONS[form.kind]}
            />
            <Button testID="gate-pass-qr-share" variant="secondary" icon="share" label="Share link" block onPress={() => share(form)} />
          </View>
        </Section>
      );
    } else if (!data.receiver && !data.items_received) {
      body = <EmptyState testID="gate-pass-qr-none" title={NO_CODES_TITLE} message={NO_CODES_MESSAGE} icon="qr" tone="sand" />;
    } else if (data.receiver?.used && !data.items_received) {
      body = <EmptyState testID="gate-pass-qr-waiting" title={WAITING_TITLE} message={WAITING_MESSAGE} icon="check" />;
    } else {
      body = <EmptyState testID="gate-pass-qr-signed" title={ALL_SIGNED_TITLE} message={ALL_SIGNED_MESSAGE} icon="check-circle" />;
    }
  }

  return (
    <Screen
      testID="gate-pass-qr-screen"
      onRefresh={() => links.refetch()}
      navBar={<NavBar testID="gate-pass-qr-nav" title={QR_TITLE} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <Group>
        <View style={{ gap: space.md }}>
          {!online ? <OfflineBanner testID="gate-pass-qr-offline-banner" status="offline" /> : null}
          {!online && data !== undefined ? (
            <Banner testID="gate-pass-qr-stale" tone="warn" title="Checked before you went offline" message="Whether a form was signed may have changed since." />
          ) : null}
          {body}
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            Anyone with a code can open the form, so show it only to the person who signs.
          </Text>
        </View>
      </Group>
    </Screen>
  );
}
