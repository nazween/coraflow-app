/**
 * Training (`/m/audit/training`): Programmes, Sessions and Certifications.
 * Programmes and sessions can be changed with `audit.training`. Certifications are read-only, with an expiry mark.
 * The certifications list is never written to disk (`persist: false`): it is HR data for all staff.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { useApiQuery } from '@/lib/query';
import { ForbiddenState, GlassButton, Group, NavBar, Screen, Segmented, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { StateFrame } from '../../core/components/StateFrame';
import { useGoBack, useOpen } from '../../core/hooks';
import { AUDIT_HOME } from '../../core/routes';
import { auditKeys } from '../../keys';
import { fetchCertifications, fetchPrograms, fetchSessions } from '../api';
import { ProgramFormSheet } from '../components/ProgramFormSheet';
import { SessionFormSheet } from '../components/SessionFormSheet';
import { Loaded, OfflineNote, RecordRow } from '../components/parts';
import { certDetail, certMark, mandatoryPill, programDetail, programPill, sessionDetail, sessionStatusPill, sessionTitle } from '../format';
import { useManageAccess } from '../hooks';
import { sessionRoute } from '../routes';
import type { Certification, Program, Session } from '../schemas';

type Tab = 'programs' | 'sessions' | 'certifications';

const TABS = [
  { value: 'programs', label: 'Programmes' },
  { value: 'sessions', label: 'Sessions' },
  { value: 'certifications', label: 'Certifications' },
];

export function TrainingScreen() {
  const access = useManageAccess();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const newRef = useRef<View>(null);
  const [tab, setTab] = useState<Tab>('programs');
  const [programSheet, setProgramSheet] = useState<{ visible: boolean; program: Program | null; opener?: SheetProps['opener'] }>({ visible: false, program: null });
  const [sessionSheet, setSessionSheet] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });

  const programs = useApiQuery<Program[], AuditMeta, Program[]>(auditKeys.training('programs'), ({ signal }) => fetchPrograms(signal), {
    select: (page) => page.data,
    enabled: access.access && tab === 'programs',
  });
  const sessions = useApiQuery<Session[], AuditMeta, Session[]>(auditKeys.training('sessions'), ({ signal }) => fetchSessions(signal), {
    select: (page) => page.data,
    enabled: access.access && tab === 'sessions',
  });
  const certifications = useApiQuery<Certification[], AuditMeta, Certification[]>(auditKeys.training('certifications'), ({ signal }) => fetchCertifications(signal), {
    select: (page) => page.data,
    enabled: access.access && tab === 'certifications',
    // Staff names with scores and certificate dates, for everybody at once: kept in memory only, never on disk.
    persist: false,
  });

  if (!access.access) {
    return (
      <StateFrame title="Training" onBack={goBack} testID="audit-training-forbidden-screen">
        <ForbiddenState testID="audit-training-forbidden" />
      </StateFrame>
    );
  }

  const add = tab === 'programs' ? 'programme' : tab === 'sessions' ? 'session' : null;
  const refreshing = tab === 'programs' ? programs.isRefetching : tab === 'sessions' ? sessions.isRefetching : certifications.isRefetching;
  const hasData = tab === 'programs' ? programs.data !== undefined : tab === 'sessions' ? sessions.data !== undefined : certifications.data !== undefined;

  const onRefresh = () => {
    if (tab === 'programs') return programs.refetch();
    if (tab === 'sessions') return sessions.refetch();
    return certifications.refetch();
  };

  return (
    <>
      <Screen
        testID="audit-training"
        onRefresh={onRefresh}
        refreshing={hasData && refreshing}
        navBar={
          <NavBar
            testID="audit-training-nav"
            title="Training"
            largeTitle
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={
              access.training && add === 'programme' ? (
                <GlassButton ref={newRef} icon="plus" accessibilityLabel="Add programme" testID="audit-training-program-new" onPress={() => setProgramSheet({ visible: true, program: null, opener: newRef })} />
              ) : access.training && add === 'session' ? (
                <GlassButton ref={newRef} icon="plus" accessibilityLabel="Add session" testID="audit-training-session-new" onPress={() => setSessionSheet({ visible: true, opener: newRef })} />
              ) : undefined
            }
          />
        }
      >
        <Group testID="audit-training-body">
          <OfflineNote />
          <Segmented testID="audit-training-tabs" accessibilityLabel="Training" options={TABS} value={tab} onChange={(value) => setTab(value as Tab)} />
          {tab === 'programs' ? (
            <Loaded
              rows={programs.data}
              isError={programs.isError}
              error={programs.error}
              onRetry={() => void programs.refetch()}
              retrying={programs.isRefetching}
              emptyTitle="No programmes yet"
              emptyMessage={access.training ? 'Tap Add programme at the top to add one.' : 'Programmes that are set up appear here.'}
              errorTitle="Couldn't load the programmes"
              testID="audit-programs-list"
            >
              {programs.data?.map((row) => (
                <RecordRow
                  key={row.id}
                  testID={`audit-program-${row.id}`}
                  icon="book"
                  title={row.name}
                  subtitle={programDetail({ category: row.category, hours: row.duration_hours, sessions: row.session_count, mandatory: row.is_mandatory })}
                  pills={[programPill(row.category), ...(row.is_mandatory ? [mandatoryPill()] : [])]}
                  hint="Opens the programme"
                  onPress={(opener) => setProgramSheet({ visible: true, program: row, opener })}
                />
              ))}
            </Loaded>
          ) : null}
          {tab === 'sessions' ? (
            <Loaded
              rows={sessions.data}
              isError={sessions.isError}
              error={sessions.error}
              onRetry={() => void sessions.refetch()}
              retrying={sessions.isRefetching}
              emptyTitle="No sessions yet"
              emptyMessage={access.training ? 'Tap Add session at the top to schedule one.' : 'Sessions that are scheduled appear here.'}
              errorTitle="Couldn't load the sessions"
              testID="audit-sessions-list"
            >
              {sessions.data?.map((row) => (
                <RecordRow
                  key={row.id}
                  testID={`audit-session-${row.id}`}
                  icon="cal"
                  title={sessionTitle(row)}
                  subtitle={sessionDetail(row)}
                  pills={[sessionStatusPill(row.status)]}
                  hint="Opens the attendance"
                  onPress={() => open(sessionRoute(row.id))}
                />
              ))}
            </Loaded>
          ) : null}
          {tab === 'certifications' ? (
            <Loaded
              rows={certifications.data}
              isError={certifications.isError}
              error={certifications.error}
              onRetry={() => void certifications.refetch()}
              retrying={certifications.isRefetching}
              emptyTitle="No certifications yet"
              emptyMessage="People who attended and have a certification appear here."
              errorTitle="Couldn't load the certifications"
              testID="audit-certs-list"
            >
              {certifications.data?.map((row) => {
                const mark = certMark(row.certified_until);
                const name = row.user_name ?? (row.user_id === null ? 'Person' : `Person ${row.user_id}`);
                return <RecordRow key={row.id} testID={`audit-cert-${row.id}`} icon="people" title={name} subtitle={certDetail({ programName: row.program_name, score: row.score, until: row.certified_until })} pills={[mark]} />;
              })}
            </Loaded>
          ) : null}
        </Group>
      </Screen>
      <ProgramFormSheet visible={programSheet.visible} program={programSheet.program} canWrite={access.training} opener={programSheet.opener} onClose={() => setProgramSheet({ visible: false, program: null })} />
      <SessionFormSheet visible={sessionSheet.visible} session={null} canWrite={access.training} opener={sessionSheet.opener} onClose={() => setSessionSheet({ visible: false })} />
    </>
  );
}
