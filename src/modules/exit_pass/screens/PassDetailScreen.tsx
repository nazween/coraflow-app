import React from 'react';
import { View } from 'react-native';

import {
  ApprovalRoute,
  FactsCard,
  ModalDetail,
  OutBackCard,
  PersonHeader,
  type Fact,
} from '@/features/workflow';
import { useIsSharedDevice, useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  OfflineBanner,
  Row,
  Section,
  SkeletonRow,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { leaveLabel, transferLabel } from '../choices';
import { QrSection } from '../components/QrSection';
import { outBack } from '../format';
import { HUB_ROUTE, isForbiddenError, isNotFoundError, knownPass, samePerson, useGoBack, useOpen, usePass } from '../hooks';
import { sendDelete, useBindExitPassClient } from '../outbox';
import { ROUTE_ICONS, passRoute, rejectedTitle, showsQr, stageStatus } from '../stage';
import { useDetailFooter } from '../slots';
import type { ExitPass } from '../types';

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The pass shows again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and this pass isn't saved on this phone yet. It shows when you are back online.";

export interface PassDetailScreenProps {
  /** The pass id from the route, or null when the route's parameter is not a number. */
  id: number | null;
  /** Closes the detail. Default: back, or the hub. */
  onClose?: () => void;
}

function factsOf(pass: ExitPass): Fact[] {
  const facts: Fact[] = [
    { label: 'Purpose', value: leaveLabel(pass.leave_type) },
    { label: 'Transport', value: transferLabel(pass.transfer_mode), icon: pass.transfer_mode === 'Boat' ? 'boat' : 'plane' },
    { label: 'Going to', value: pass.destination, icon: 'pin' },
  ];
  if (pass.number) facts.push({ label: 'Pass number', value: pass.number });
  const maker = pass.created_by_name?.trim();
  if (maker && maker !== pass.person.name) facts.push({ label: 'Requested by', value: maker });
  return facts;
}

/**
 * One exit pass as a full-screen modal (EXP-05): who it is for, the days out and back, the facts, the route through the head of
 * department, Human Resources and Security at the jetty, the reason when it was rejected, and the QR code once it is approved.
 * Edit shows while the pass waits for the HOD; "Withdraw request" asks first and then leaves the lists at once, and comes back if
 * the server refuses. Part 2 puts the approver's and the gate's buttons in the footer (`setDetailFooter`).
 *
 * It opens at once with what the list row already knew, and an approved pass keeps its code with no connection (the query cache
 * is saved on a personal phone; on a shared phone nothing is, and the screen says so when it is offline).
 */
export function PassDetailScreen({ id, onClose }: PassDetailScreenProps) {
  const client = useBindExitPassClient();
  const { space } = useTheme();
  const goBack = useGoBack(HUB_ROUTE);
  const close = onClose ?? goBack;
  const open = useOpen();
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const me = useMe();
  const allowed = useCan('exit_pass.access');
  const Footer = useDetailFooter();
  // Somebody else's pass (opened from "All passes" or, in part 2, from the approvals) is kept off the disk: only the person's own
  // passes need to open with no connection. Until the pass is known it is treated as the person's own.
  const known = id === null ? undefined : knownPass(client, id);
  const othersPass = known !== undefined && me != null && !samePerson(me.user.staff_id, known.person.staff_id);
  const query = usePass(allowed ? id : null, { persist: othersPass ? false : undefined });

  const frame = (content: React.ReactNode) => (
    <ModalDetail testID="exit-pass-detail" title="Exit pass" closeLabel="Close exit pass" onClose={close}>
      <Group>{content}</Group>
    </ModalDetail>
  );

  if (!allowed) return frame(<ForbiddenState testID="exit-pass-detail-forbidden" />);
  if (id === null) return frame(<EmptyState testID="exit-pass-detail-missing" icon="exit" title="We couldn't find that pass" message="It may have been withdrawn." />);

  // A 403 or a 404 is final even when a copy of the pass is cached: the pass was withdrawn or deleted, or the person may no longer
  // see it, so an old copy (with its QR code and its Edit and Withdraw rows) must not be shown as if it were live.
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="exit-pass-detail-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) {
    return frame(<EmptyState testID="exit-pass-detail-missing" icon="exit" title="We couldn't find that pass" message="It may have been withdrawn." />);
  }

  const page = query.data;
  if (page === undefined) {
    if (query.isError) {
      return frame(
        <ErrorState testID="exit-pass-detail-error" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />,
      );
    }
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="exit-pass-detail-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
        />,
      );
    }
    return frame(<SkeletonRow testID="exit-pass-detail-skeleton" count={3} leading="circle" card />);
  }

  const pass = page.data;
  const status = stageStatus(pass.stage);
  const { out, back, duration } = outBack(pass);
  const mine = me != null && samePerson(me.user.staff_id, pass.person.staff_id);
  const rejected = pass.stage === 'rejected' || pass.stage === 'gate_rejected';
  const reason = pass.reject_reason?.trim();
  const canAct = pass.can.approve || pass.can.reject || pass.can.security_approve || pass.can.security_reject;

  const edit = () => open(`${HUB_ROUTE}/${pass.id}/edit`);
  const withdraw = async () => {
    const confirmed = await confirm({
      title: mine ? 'Withdraw this request?' : 'Delete this pass?',
      message: mine
        ? 'Your head of department will no longer see it. You can ask again at any time.'
        : `${pass.person.name || 'The traveller'} will no longer have this pass.`,
      confirmLabel: mine ? 'Withdraw' : 'Delete',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (!confirmed) return;
    if (await sendDelete(client, pass)) {
      toast({ message: mine ? 'Request withdrawn' : 'Pass deleted' });
      close();
    }
  };

  // eslint-disable-next-line react-hooks/static-components -- a slot component registered once at load, not created in render
  const footer = Footer && canAct ? <Footer pass={pass} close={close} /> : undefined;

  return (
    <ModalDetail
      testID="exit-pass-detail"
      title="Exit pass"
      closeLabel="Close exit pass"
      onClose={close}
      onRefresh={() => query.refetch()}
      footer={footer}
    >
      {!online ? (
        <Group style={{ marginBottom: space.md }}>
          <OfflineBanner testID="exit-pass-detail-offline-banner" status="offline" />
        </Group>
      ) : null}

      <PersonHeader person={pass.person} status={status} />

      {rejected ? (
        <Group style={{ marginBottom: space.md }}>
          <Banner testID="exit-pass-reject-reason" tone="danger" icon="x-circle" title={rejectedTitle(pass)} message={reason ? reason : undefined} />
        </Group>
      ) : null}

      {showsQr(pass) ? <QrSection value={pass.qr_value} number={pass.number} /> : null}

      <OutBackCard out={out} back={back} duration={duration} />
      <FactsCard facts={factsOf(pass)} />

      <Group>
        <Section title="Approval route" variant="small">
          <ApprovalRoute steps={passRoute(pass)} icons={ROUTE_ICONS} style={{ marginHorizontal: 0, marginBottom: 0 }} />
        </Section>
      </Group>

      {pass.can.edit || pass.can.delete ? (
        <Group>
          <Card>
            {pass.can.edit ? (
              <Row testID="exit-pass-edit" icon="pencil" iconTone="sky" title="Edit pass" accessibilityHint="Change the days, destination or leave type" onPress={edit} />
            ) : null}
            {pass.can.delete ? (
              <Row
                testID="exit-pass-withdraw"
                title={mine ? 'Withdraw request' : 'Delete pass'}
                destructive
                chevron={false}
                onPress={() => void withdraw()}
              />
            ) : null}
          </Card>
        </Group>
      ) : null}
      <View style={{ height: space.sm }} />
    </ModalDetail>
  );
}
