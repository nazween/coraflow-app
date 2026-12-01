import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { formatDate } from '@/features/datetime';
import {
  ApprovalRoute,
  ApproveBar,
  FactsCard,
  ModalDetail,
  RejectSheet,
  SETTLE_MS,
  StatusPill,
  useUndoableAction,
  type Fact,
} from '@/features/workflow';
import { getAccessToken } from '@/lib/api';
import { downloadAndShare } from '@/lib/files';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  OfflineBanner,
  Row,
  SkeletonRow,
  Text,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { approvePath, pdfFileName, pdfPath, rejectPath } from '../api';
import { itemDetail } from '../components/ItemsList';
import { RemarksSheet } from '../components/RemarksSheet';
import {
  isForbiddenError,
  isNotFoundError,
  qrRoute,
  useBindGatePassClient,
  useGoBack,
  useOpen,
  usePass,
} from '../hooks';
import { GATE_PASS_MODULE } from '../keys';
import { APPROVE_KIND, REJECT_KIND, applyDecision, rememberDecision, restore, type Decision } from '../outbox';
import { REFERENCE_LABELS, limitText, quantityLabel, type GatePass, type ReferenceType } from '../schemas';
import { ROUTE_ICONS, itemsLabel, pillFor, returnLine, routeSteps, stageSentence } from '../stage';

/** What the reject sheet offers (GP-06). */
export const REJECT_REASONS = ['Wrong items', 'Missing paperwork', 'Not authorised', 'Other'] as const;

export const DETAIL_TITLE = 'Gate pass';
export const PDF_FAILED_MESSAGE = "We couldn't get the PDF. Try again.";
export const PDF_NO_SHARE_MESSAGE = "This phone can't share files.";
export const NOT_FOUND_TITLE = "This gate pass isn't available";
export const NOT_FOUND_MESSAGE = 'It may have been removed, or it is not one you can open.';

/** What the share sheet says on a failure: the server's sentence for a refusal, else a plain one. */
export function pdfFailure(error: unknown): string {
  if (typeof error !== 'object' || error === null) return PDF_FAILED_MESSAGE;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === 'network' || code === 'aborted' || code === 'share_failed') return PDF_FAILED_MESSAGE;
  return typeof message === 'string' && message.trim() !== '' ? message : PDF_FAILED_MESSAGE;
}

/** The facts under the heading: the reference, the supplier and who prepared the pass. */
export function factsOf(pass: GatePass): Fact[] {
  const type = pass.reference.type as ReferenceType;
  const preparer = [pass.prepared_by.name, pass.prepared_by.department].filter((part): part is string => !!part && part.trim() !== '').join(' · ');
  const facts: Fact[] = [
    { label: REFERENCE_LABELS[type] ?? 'Reference', value: pass.reference.value },
    { label: 'Supplier', value: pass.supplier.business_name },
    { label: 'Contact person', value: pass.supplier.contact_person },
    { label: 'Contact', value: pass.supplier.contact },
  ];
  if (pass.total_packages !== null) facts.push({ label: 'Packages', value: String(pass.total_packages) });
  if (preparer !== '') facts.push({ label: 'Prepared by', value: preparer, icon: 'me' });
  return facts.filter((fact) => fact.value.trim() !== '');
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text
      role="caption"
      tone="muted"
      accessibilityRole="header"
      style={{ textTransform: 'uppercase', letterSpacing: 0.65, marginHorizontal: 20, marginBottom: 8 }}
    >
      {children}
    </Text>
  );
}

/** What the ModalDetail shows while there is no pass to show: a skeleton, or the reason there is none. */
function Frame({ onClose, children, testID }: { onClose: () => void; children: React.ReactNode; testID: string }) {
  return (
    <ModalDetail title={DETAIL_TITLE} closeLabel="Close gate pass" onClose={onClose} testID={testID}>
      {children}
    </ModalDetail>
  );
}

export interface DetailScreenProps {
  /** The pass's id, from the route. */
  id: string;
}

/**
 * `/m/gate_pass/{id}`: one gate pass as a full-screen modal (GP-03 to GP-07, GP-09). The number and the day, where it stands,
 * the reference and the supplier, the items, the approval route (the three steps, then the two forms that stay on the website),
 * the reason when it was rejected, "Share PDF", and the codes of the receiver forms. A person who may decide it (`can.approve`)
 * gets the Approve and Reject bar; an approval can carry a remark, and both go through the outbox with five seconds of Undo.
 */
export function DetailScreen({ id }: DetailScreenProps) {
  const allowed = useCan('gate_pass.access');
  const goBack = useGoBack();
  if (!allowed) {
    return (
      <Frame testID="gate-pass-detail-forbidden-screen" onClose={goBack}>
        <ForbiddenState testID="gate-pass-detail-forbidden" />
      </Frame>
    );
  }
  return <Detail id={id} />;
}

function Detail({ id }: { id: string }) {
  useBindGatePassClient();
  const { space } = useTheme();
  const client = useQueryClient();
  const undoable = useUndoableAction();
  const goBack = useGoBack();
  const open = useOpen();
  const online = useIsOnline();
  const query = usePass(id);
  // A refusal or a "not found" from the server is final: a cached copy is not shown for a pass that is gone or no longer open
  // to the person.
  const gone = query.isError && (isForbiddenError(query.error) || isNotFoundError(query.error));
  const pass = gone ? undefined : query.data;

  const rejectButton = useRef<View>(null);
  const remarkRow = useRef<View>(null);
  const [rejecting, setRejecting] = useState(false);
  const [remarking, setRemarking] = useState(false);
  const [remarks, setRemarks] = useState('');
  // Approve optimistically takes the buttons away; the bar stays for its check to be drawn and for the screen to close.
  const [decided, setDecided] = useState(false);
  const [sharing, setSharing] = useState(false);
  const sharingNow = useRef(false);

  if (!pass) {
    let body: React.ReactNode;
    if (query.isError && isForbiddenError(query.error)) {
      body = <ForbiddenState testID="gate-pass-detail-forbidden" />;
    } else if (query.isError && isNotFoundError(query.error)) {
      body = <EmptyState testID="gate-pass-detail-missing" title={NOT_FOUND_TITLE} message={NOT_FOUND_MESSAGE} icon="gate" tone="sand" />;
    } else if (query.isError) {
      body = (
        <ErrorState
          testID="gate-pass-detail-error"
          title="Couldn't load this gate pass"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    } else if (query.fetchStatus === 'paused') {
      body = <ErrorState testID="gate-pass-detail-offline" title="Couldn't load this gate pass" error={{ code: 'network' }} onRetry={() => void query.refetch()} retrying={false} />;
    } else {
      body = <SkeletonRow testID="gate-pass-detail-skeleton" count={4} leading="square" card />;
    }
    return (
      <Frame testID="gate-pass-detail-screen" onClose={goBack}>
        <Group>{body}</Group>
      </Frame>
    );
  }

  const status = pillFor(pass);
  const showBar = pass.can.approve || decided;

  const decide = async (decision: Decision) => {
    let saved: ReturnType<typeof applyDecision> = [];
    const approving = decision.kind === 'approve';
    const entryId = await undoable.run({
      enqueue: {
        module: GATE_PASS_MODULE,
        kind: approving ? APPROVE_KIND : REJECT_KIND,
        method: 'POST',
        path: approving ? approvePath(pass.id) : rejectPath(pass.id),
        body: decision.kind === 'approve' ? (remarks === '' ? {} : { remarks: limitText(remarks) }) : { reason: decision.reason },
      },
      optimistic: () => {
        saved = applyDecision(client, pass.id, decision);
        setDecided(true);
      },
      rollback: () => {
        restore(client, saved);
        setDecided(false);
      },
      message: approving ? 'Approved' : 'Rejected',
      toastDelayMs: approving ? SETTLE_MS : undefined,
    });
    if (entryId) rememberDecision(entryId, saved);
  };

  const sharePdf = () => {
    requireOnline(
      () => {
        if (sharingNow.current) return;
        sharingNow.current = true;
        setSharing(true);
        void (async () => {
          try {
            const result = await downloadAndShare({
              url: pdfPath(pass.id),
              fileName: pdfFileName(pass.number),
              mime: 'application/pdf',
              getToken: getAccessToken,
              title: `Gate pass ${pass.number}`,
            });
            if (!result.shared) toast({ message: PDF_NO_SHARE_MESSAGE, tone: 'info' });
          } catch (error) {
            toast({ message: pdfFailure(error), tone: 'danger' });
          } finally {
            sharingNow.current = false;
            setSharing(false);
          }
        })();
      },
      { toast },
    );
  };

  const footer = showBar ? (
    <ApproveBar
      testID="gate-pass-approve-bar"
      rejectRef={rejectButton}
      approveLabel="Approve gate pass"
      onApprove={() => void decide({ kind: 'approve' })}
      onReject={() => setRejecting(true)}
      onSettled={goBack}
    />
  ) : undefined;

  return (
    <>
      <ModalDetail
        testID="gate-pass-detail-screen"
        title={DETAIL_TITLE}
        closeLabel="Close gate pass"
        onClose={goBack}
        onRefresh={() => query.refetch()}
        footer={footer}
      >
        {!online ? <OfflineBanner testID="gate-pass-detail-offline-banner" status="offline" style={{ marginHorizontal: space.gutter, marginBottom: space.md }} /> : null}

        <View style={{ paddingHorizontal: 20, paddingBottom: 18, gap: 6 }}>
          <Text role="title" tone="lagoon" testID="gate-pass-number" accessibilityRole="header">
            {pass.number}
          </Text>
          <Text role="subhead" tone="muted" testID="gate-pass-date">
            {pass.date ? `Prepared ${formatDate(pass.date)}` : 'Prepared'}
          </Text>
          <StatusPill {...status} style={{ alignSelf: 'flex-start', marginTop: 2 }} testID="gate-pass-status" />
          <Text role="callout" testID="gate-pass-stage-sentence" style={{ marginTop: 4 }}>
            {stageSentence(pass.stage)}
          </Text>
        </View>

        {pass.stage === 'rejected' ? (
          <Banner
            testID="gate-pass-rejection"
            tone="danger"
            icon="x-circle"
            title="This gate pass was rejected"
            message={pass.rejection_reason?.trim() || 'No reason was given.'}
            style={{ marginHorizontal: space.gutter, marginBottom: space.lg }}
          />
        ) : null}

        <FactsCard testID="gate-pass-facts" facts={factsOf(pass)} />

        <SectionTitle>{`Items · ${itemsLabel(pass.items.length)}`}</SectionTitle>
        <Group>
          <Card testID="gate-pass-detail-items" separatorInset={space.lg}>
            {pass.items.map((item, index) => (
              <Row
                key={item.id > 0 ? item.id : `item-${index}`}
                testID={`gate-pass-detail-item-${index}`}
                title={item.description}
                subtitle={
                  itemDetail({
                    key: String(item.id),
                    serialNumber: item.serial_number ?? '',
                    description: item.description,
                    quantity: item.quantity,
                    unit: item.unit,
                    reason: item.reason,
                    estimatedReturnDate: item.estimated_return_date ?? '',
                  }) || undefined
                }
                value={quantityLabel(item.quantity, item.unit)}
                accessibilityLabel={[
                  `${item.description}, ${quantityLabel(item.quantity, item.unit)}`,
                  item.reason,
                  returnLine(item.estimated_return_date),
                ]
                  .filter((part): part is string => !!part)
                  .join('. ')}
              />
            ))}
          </Card>
        </Group>

        <SectionTitle>Approval route</SectionTitle>
        <ApprovalRoute testID="gate-pass-route" steps={routeSteps(pass)} icons={ROUTE_ICONS} />

        {pass.can.approve ? (
          <Group footer="Your remark is saved with your approval.">
            <Card>
              <Row
                ref={remarkRow}
                testID="gate-pass-remark-row"
                icon="msg"
                title={remarks === '' ? 'Add a remark' : 'Your remark'}
                subtitle={remarks === '' ? 'Optional' : remarks}
                onPress={() => setRemarking(true)}
                accessibilityHint="Opens a box to write a remark for your approval"
              />
            </Card>
          </Group>
        ) : null}

        <Group>
          <View style={{ gap: space.md }}>
            <Button
              testID="gate-pass-share-pdf"
              variant="secondary"
              icon="share"
              label="Share PDF"
              loading={sharing}
              accessibilityHint="Downloads the gate pass as a PDF and opens the share sheet"
              block
              onPress={sharePdf}
            />
            {pass.stage !== 'rejected' ? (
              <Button
                testID="gate-pass-open-qr"
                variant="tinted"
                icon="qr"
                label="Receiver form codes"
                accessibilityHint="Shows the QR codes of the two forms the receiver signs"
                block
                onPress={() => open(qrRoute(pass.id))}
              />
            ) : null}
          </View>
        </Group>
      </ModalDetail>

      <RejectSheet
        visible={rejecting}
        onClose={() => setRejecting(false)}
        opener={rejectButton}
        title="Reject this gate pass?"
        subtitle={`${pass.prepared_by.name || 'The person who prepared it'} will see your reason in CoraFlow.`}
        noteLabel="Note (optional)"
        confirmLabel="Reject gate pass"
        reasons={REJECT_REASONS}
        onSubmit={({ reason }) => {
          setRejecting(false);
          // The server takes at most 500 characters; a longer note would be refused once the Undo window is over.
          void decide({ kind: 'reject', reason: limitText(reason) });
          goBack();
        }}
      />

      <RemarksSheet
        visible={remarking}
        value={remarks}
        opener={remarkRow}
        onClose={() => setRemarking(false)}
        onSave={(text) => {
          setRemarks(text);
          setRemarking(false);
        }}
      />
    </>
  );
}
