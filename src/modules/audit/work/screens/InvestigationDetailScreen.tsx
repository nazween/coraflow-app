/**
 * One investigation (`/m/audit/investigations/[id]`, task C-APP-AUD-03, acceptance 5): its status and severity, who leads it and which
 * issue it looks into, the description, the root cause and the resolution (the fields of the website's form), its evidence, and what a
 * person with `audit.investigations` can do from here: move it one step (Start, Submit review, Close: the website's one button; Close
 * is asked first, because a closed investigation cannot be reopened), edit it, and, with `audit.all`, delete it.
 *
 * The screen is a scroll of Groups. Investigations have no comments on the website, so there is no comment box. A person without the
 * write permission sees the same page without the step button, the Edit button and Delete.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { FactsCard, useSubmit, type Fact } from '@/features/workflow';
import { useIsOnline } from '@/lib/net';
import { useApiQuery } from '@/lib/query';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Card, ForbiddenState, GlassButton, Group, Row, Section, Text, confirm, toast, useTheme } from '@/ui';

import type { AuditMeta } from '../../api';
import { auditDateTime, zoneOf } from '../../dates';
import { useGoBack } from '../../core/hooks';
import { auditKeys } from '../../keys';
import { fetchInvestigation, stepInvestigation } from '../api';
import { DetailFrame, DetailState, PillRow, fact } from '../components/DetailParts';
import { InvestigationFormSheet } from '../components/InvestigationFormSheet';
import { investigationStatusPill, investigationStep, severityPill, statusTargets } from '../format';
import { OFFLINE, refreshAfter, useKeptKey, useOnlineWrite, useWorkAccess, useWorkDelete } from '../hooks';
import { INVESTIGATIONS_ROUTE } from '../routes';
import { investigationStepPayload, type Investigation, type InvestigationStatus } from '../schemas';

export interface InvestigationDetailScreenProps {
  id: number;
}

/** A block of the website's detail: a heading, the text, and a coloured bar on the left (the website's `border-l-2`). */
function TextBlock({ heading, text, accent, testID }: { heading: string; text: string; accent: string; testID: string }) {
  const { space } = useTheme();
  return (
    <View testID={testID} accessible accessibilityRole="text" accessibilityLabel={`${heading}: ${text}`} style={{ borderStartWidth: 3, borderStartColor: accent, paddingStart: space.md, gap: space.xs }}>
      <Text role="caption" tone="muted">
        {heading}
      </Text>
      <Text role="body">{text}</Text>
    </View>
  );
}

export function InvestigationDetailScreen({ id }: InvestigationDetailScreenProps) {
  const client = useQueryClient();
  const access = useWorkAccess();
  const goBack = useGoBack(INVESTIGATIONS_ROUTE);
  const online = useIsOnline();
  const onlineWrite = useOnlineWrite();
  const { keyed, forget } = useKeptKey();
  const remove = useWorkDelete('investigation');
  const { color, space } = useTheme();

  const [editing, setEditing] = useState(false);
  const editRef = useRef<View>(null);
  const deleteRef = useRef<View>(null);
  const stepRef = useRef<View>(null);

  const query = useApiQuery<Investigation, AuditMeta>(auditKeys.investigation(id), ({ signal }) => fetchInvestigation(id, signal), { enabled: access.access });
  const zone = zoneOf(query.data?.meta);
  const row = query.data?.data;
  const ready = row !== undefined;

  // The website's one step: the next status, and its word for it.
  const next = ready ? statusTargets('investigation', row.status)[0] : undefined;
  const verb = ready ? investigationStep(row.status) : null;
  const facts: Fact[] = row
    ? [
        fact('Lead', row.lead_name ?? 'None', 'people'),
        fact('Linked issue', row.issue_title ?? 'None', 'alert'),
        fact('Created', auditDateTime(row.created_at, zone) || 'Unknown', 'clock'),
        fact('Updated', auditDateTime(row.updated_at, zone) || 'Unknown', 'history'),
        ...(row.root_cause_category ? [fact('Root cause', row.root_cause_category, 'search')] : []),
      ]
    : [];

  const { submit: step, busy: stepping } = useSubmit<[], void>(async () => {
    if (row === undefined || next === undefined) return;
    // `next` is one of the website's steps (a status of an investigation) by `statusTargets`.
    const payload = investigationStepPayload(row, next as InvestigationStatus);
    // The website's one step, with the investigation's fields: save_investigation with the next status.
    const done = await onlineWrite(() => keyed(payload, (key) => stepInvestigation(row, next as InvestigationStatus, key)));
    if (done === OFFLINE) return;
    // Done: the same step chosen again later is a new write, under a new key.
    forget(payload);
    void refreshAfter(client, 'investigation', id, 'updated');
    toast({ message: `Status changed to ${investigationStatusPill(next).label}`, tone: 'success' });
  });

  /**
   * The step button. Close is asked first: a closed investigation has no way back (the website offers no step after it, and its form
   * sends no status). Start and Submit review are one tap, as on the website. Offline nothing is asked: the write says "Needs a
   * connection" by itself.
   */
  const onStep = async () => {
    if (next === 'closed' && online) {
      const yes = await confirm({
        title: 'Close this investigation?',
        message: 'A closed investigation cannot be reopened.',
        confirmLabel: 'Close investigation',
        destructive: true,
        opener: stepRef,
      });
      if (!yes) return;
    }
    void step();
  };

  /** Deletes it and, once it is gone, back to the list. */
  const onDelete = (recordId: number) =>
    void remove(recordId, deleteRef).then((deleted) => {
      if (deleted) goBack();
    });

  if (!access.access) {
    return (
      <DetailFrame testID="audit-investigation-detail" title="Investigation" onBack={goBack}>
        <Group>
          <ForbiddenState testID="audit-investigation-detail-forbidden" />
        </Group>
      </DetailFrame>
    );
  }

  const body = ready ? (
    <>
      <Group>
        <Card padded testID="audit-investigation-header">
          <View style={{ gap: space.sm }}>
            <Text role="title2" accessibilityRole="header">
              {row.title}
            </Text>
            <PillRow testID="audit-investigation-pills" pills={[investigationStatusPill(row.status), severityPill(row.severity)]} />
          </View>
        </Card>
        {access.investigations && next !== undefined && verb !== null ? (
          <Button ref={stepRef} testID="audit-investigation-step" label={verb} icon="arrow-r" block loading={stepping} loadingLabel="Saving..." onPress={() => void onStep()} />
        ) : null}
      </Group>

      <Group>
        <FactsCard testID="audit-investigation-facts" facts={facts} />
      </Group>

      {row.description ? (
        <Group>
          <Section title="Description">
            <Card padded>
              <Text testID="audit-investigation-description" role="body">
                {row.description}
              </Text>
            </Card>
          </Section>
        </Group>
      ) : null}

      {row.root_cause_description ? (
        <Group>
          <Section title="Root cause">
            <Card padded>
              <TextBlock testID="audit-investigation-root-cause" heading={row.root_cause_category ?? 'Root cause'} text={row.root_cause_description} accent={color.coralInk} />
            </Card>
          </Section>
        </Group>
      ) : null}

      {row.resolution ? (
        <Group>
          <Section title="Resolution">
            <Card padded>
              <TextBlock testID="audit-investigation-resolution" heading="Resolution" text={row.resolution} accent={color.tealInk} />
            </Card>
          </Section>
        </Group>
      ) : null}

      {row.evidence.length > 0 ? (
        <Group>
          <Section title="Evidence">
            <Card testID="audit-investigation-evidence">
              {row.evidence.map((piece, index) => (
                <Row
                  key={piece.id}
                  testID={`audit-investigation-evidence-${piece.id}`}
                  icon="clip"
                  title={piece.description || `Evidence ${index + 1}`}
                  subtitle={[piece.uploader_name, auditDateTime(piece.created_at, zone)].filter((part) => typeof part === 'string' && part !== '').join(' · ') || undefined}
                />
              ))}
            </Card>
          </Section>
        </Group>
      ) : null}

      {access.investigations && access.canDelete ? (
        <Group>
          <Card>
            <View ref={deleteRef} collapsable={false}>
              <Row testID="audit-investigation-delete" icon="x" title="Delete investigation" destructive onPress={() => onDelete(id)} />
            </View>
          </Card>
        </Group>
      ) : null}
    </>
  ) : (
    <DetailState
      pending={query.isPending}
      paused={query.fetchStatus === 'paused'}
      error={query.error}
      online={online}
      onRetry={() => void query.refetch()}
      retrying={query.isRefetching}
      onBack={goBack}
      errorTitle="Couldn't load this investigation"
      missingLabel="this investigation"
      testID="audit-investigation-detail"
    />
  );

  return (
    <>
      <DetailFrame
        testID="audit-investigation-detail"
        title="Investigation"
        onBack={goBack}
        trailing={ready && access.investigations ? <GlassButton ref={editRef} icon="pencil" accessibilityLabel="Edit investigation" testID="audit-investigation-edit" onPress={() => setEditing(true)} /> : undefined}
        onRefresh={() => query.refetch()}
        refreshing={query.isRefetching}
      >
        {body}
      </DetailFrame>
      {ready ? <InvestigationFormSheet visible={editing} investigation={row} opener={editRef} onClose={() => setEditing(false)} /> : null}
    </>
  );
}
