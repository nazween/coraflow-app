import React from 'react';

import { formatDate } from '@/lib/format';
import { Card, Group, Pill, Row, Section } from '@/ui';

import { expiresInWords, expiryState, maldivesToday } from '../dates';

export interface DocumentsGroupProps {
  idNo: string | null;
  passportNo: string | null;
  passportExpDate: string | null;
  workPermitExpDate: string | null;
  /** The Maldives day, for tests. Default: today. */
  today?: string;
}

/** The pill that warns about an expiry date: coral ink within 30 days, red once it has passed. Nothing for a date that is far off. */
export function ExpiryPill({ date, today }: { date: string | null; today: string }) {
  const state = expiryState(date, today);
  if (state.kind === 'soon') return <Pill tone="coral" icon="clock" label={expiresInWords(state.days)} />;
  if (state.kind === 'expired') return <Pill tone="danger" icon="alert" label="Expired" />;
  return null;
}

const NOT_ON_FILE = 'Not on file';

/**
 * Documents (profile): ID number, passport number and expiry, work permit expiry. A passport or permit that runs out within
 * 30 days (or already has) carries a pill, so HR sees it without reading dates.
 */
export function DocumentsGroup({ idNo, passportNo, passportExpDate, workPermitExpDate, today = maldivesToday() }: DocumentsGroupProps) {
  const dateOrNone = (iso: string | null) => (iso ? formatDate(iso) || NOT_ON_FILE : NOT_ON_FILE);
  return (
    <Group testID="documents-group">
      <Section title="Documents" variant="small">
        <Card>
          <Row icon="idcard" title={idNo || NOT_ON_FILE} subtitle="ID number" />
          <Row icon="book" title={passportNo || NOT_ON_FILE} subtitle="Passport number" />
          <Row
            icon="cal"
            title={dateOrNone(passportExpDate)}
            subtitle="Passport expires"
            trailing={<ExpiryPill date={passportExpDate} today={today} />}
          />
          <Row
            icon="cal"
            title={dateOrNone(workPermitExpDate)}
            subtitle="Work permit expires"
            trailing={<ExpiryPill date={workPermitExpDate} today={today} />}
          />
        </Card>
      </Section>
    </Group>
  );
}
