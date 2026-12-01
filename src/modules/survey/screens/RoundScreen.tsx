import React, { useRef, useState } from 'react';
import { View, type View as ViewType } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  Banner,
  Card,
  CountUp,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  Pill,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { isRoundId, updateLink, updateRound } from '../api';
import { ExportSheet } from '../components/ExportSheet';
import { LinkNameSheet } from '../components/LinkNameSheet';
import { LinkRow } from '../components/LinkRow';
import { LinkSheet } from '../components/LinkSheet';
import { OneFieldForm } from '../components/OneFieldForm';
import { SwitchRow } from '../components/SwitchRow';
import { answersLabel, linksLabel } from '../format';
import { patchRound, refreshRound, useBlockScreenCapture, useRound, useSwitchSave } from '../hooks';
import { surveyKeys } from '../keys';
import { ROUTES, leave, openRoute } from '../navigation';
import { roundTitleSchema, type RoundDetail, type SurveyLink } from '../schemas';

/** A department link with its own switch: opens and closes the link as it is flipped, with the spinner and the "Saved" tick. */
function LinkItem({
  roundId,
  link,
  onOpen,
  disabled,
}: {
  roundId: string;
  link: SurveyLink;
  onOpen: (link: SurveyLink, opener: React.RefObject<ViewType | null>) => void;
  disabled: boolean;
}) {
  const client = useQueryClient();
  const saver = useSwitchSave(link.is_open, async (next) => {
    const saved = await updateLink(link.id, { is_open: next });
    patchRound(client, roundId, (detail) => ({
      ...detail,
      links: detail.links.map((item) => (item.id === saved.id ? { ...item, is_open: saved.is_open } : item)),
    }));
  });
  return (
    <LinkRow
      link={link}
      isOpen={saver.value}
      status={saver.status}
      onToggle={(next) => requireOnline(() => void saver.toggle(next), { toast })}
      onPress={onOpen}
      switchDisabled={disabled}
    />
  );
}

/**
 * One round (SURV-03 to SURV-08, SURV-11): its title (editable), the "Accepting answers" switch, how many answers it has so
 * far, and one row for every department link with a switch of its own and its answer count. A link opens a sheet with the QR
 * code, Copy link, Share, Open in browser, Rename and Delete. Rows lead on to the results, the suggestions and the Excel export.
 *
 * Every change needs a connection and is saved as it is made. Staff answer on the anonymous web page, never in the app: no
 * screen here loads that page, and the signed-in session never touches it. Screenshots are blocked and nothing is written to
 * the phone's disk.
 */
export function RoundScreen({ id }: { id: string }) {
  useBlockScreenCapture();
  const canManage = useCan('survey.manage');
  const online = useIsOnline();
  const client = useQueryClient();
  const { space } = useTheme();

  const validId = isRoundId(id);
  const query = useRound(id, canManage);
  const detail = query.data;

  const [pickedLinkId, setPickedLinkId] = useState<number | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkOpener, setLinkOpener] = useState<React.RefObject<ViewType | null> | undefined>(undefined);
  const [addOpen, setAddOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportOpener = useRef<ViewType>(null);

  const forbidden = !canManage || (isApiError(query.error) && query.error.isForbidden());
  const missing = canManage && (!validId || (isApiError(query.error) && query.error.isNotFound()));

  const isOpen = detail?.survey.status === 'open';
  const statusSaver = useSwitchSave(isOpen, async (next) => {
    const saved = await updateRound(id, { status: next ? 'open' : 'closed' });
    patchRound(client, id, (current) => ({ ...current, survey: { ...current.survey, status: saved.status, title: saved.title } }));
    void invalidateForNotice(client, [[...surveyKeys.list()]]);
  });

  const saveTitle = async (title: string) => {
    const saved = await updateRound(id, { title });
    patchRound(client, id, (current) => ({ ...current, survey: { ...current.survey, status: saved.status, title: saved.title } }));
    void invalidateForNotice(client, [[...surveyKeys.list()]]);
    toast({ message: 'Title saved' });
  };

  const refresh = () => refreshRound(client, id);

  const openLink = (link: SurveyLink, opener: React.RefObject<ViewType | null>) => {
    setPickedLinkId(link.id);
    setLinkOpener(opener);
    setLinkOpen(true);
  };

  const linkOf = (current: RoundDetail | undefined): SurveyLink | null =>
    current?.links.find((item) => item.id === pickedLinkId) ?? null;
  const pickedLink = linkOf(detail);

  const total = detail ? detail.links.reduce((sum, link) => sum + link.responses, 0) : 0;

  const navBar = (
    <NavBar
      testID="survey-round-nav"
      title={detail?.survey.title || 'Survey round'}
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (missing) {
    body = (
      <Group>
        <EmptyState
          testID="round-missing"
          icon="chart"
          tone="fill"
          title="This round isn't there any more"
          message="It may have been removed. Go back to the list of surveys."
          action={{ label: 'Go back', onPress: leave }}
        />
      </Group>
    );
  } else if (detail === undefined && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="round-error"
          title="Couldn't load this round"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (detail === undefined && query.fetchStatus === 'paused') {
    body = (
      <Group>
        <ErrorState
          testID="round-offline-empty"
          title="Couldn't load this round"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (detail === undefined) {
    body = (
      <Group testID="round-loading">
        <Card>
          <SkeletonRow count={5} lines={2} />
        </Card>
      </Group>
    );
  } else {
    body = (
      <>
        {!online ? (
          <Group>
            <Banner
              testID="round-offline"
              tone="warn"
              icon="cloud-off"
              title="Offline · surveys can't be changed"
              message="You can still read what is saved."
            />
          </Group>
        ) : null}

        <Group>
          <Card padded testID="round-summary">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
              <View style={{ flexShrink: 1 }}>
                <CountUp value={total} accessibilityLabel={`${answersLabel(total)} in total`} testID="round-total" />
                <Text role="subhead" tone="muted">
                  {total === 1 ? 'answer so far' : 'answers so far'} · {linksLabel(detail.links.length)}
                </Text>
              </View>
              <Pill
                testID="round-status"
                label={isOpen ? 'Open' : 'Closed'}
                icon={isOpen ? 'check-circle' : 'slash'}
                tone={isOpen ? 'teal' : 'grey'}
              />
            </View>
          </Card>
        </Group>

        <Group>
          <Section title="Round" variant="small">
            <Card>
              <SwitchRow
                testID="round-open-switch"
                icon="check-circle"
                title="Accepting answers"
                subtitle={isOpen ? 'Staff can answer on every open link.' : 'No link takes answers while this is off.'}
                value={statusSaver.value}
                status={statusSaver.status}
                disabled={!online}
                onToggle={(next) => requireOnline(() => void statusSaver.toggle(next), { toast })}
              />
            </Card>
          </Section>
        </Group>

        <Group>
          <Section title="Title" variant="small">
            <Card padded>
              <OneFieldForm
                testID="round-title-form"
                label="Round title"
                initial={detail.survey.title}
                submitLabel="Save title"
                requireChange
                rule={roundTitleSchema}
                serverField="title"
                onSubmit={saveTitle}
              />
            </Card>
          </Section>
        </Group>

        <Group footer={isOpen ? undefined : 'This round is closed, so no link takes answers.'}>
          <Section
            title="Department links"
            aside={linksLabel(detail.links.length)}
            action={{ label: 'Add link', icon: 'plus', onPress: () => requireOnline(() => setAddOpen(true), { toast }), disabled: !online }}
          >
            {detail.links.length === 0 ? (
              <EmptyState
                testID="links-empty"
                icon="qr"
                tone="fill"
                title="No department links"
                message="Add a link for each team. Every link has its own address and QR code."
              />
            ) : (
              <Card testID="links-list">
                {detail.links.map((link) => (
                  <LinkItem key={link.id} roundId={id} link={link} onOpen={openLink} disabled={!online} />
                ))}
              </Card>
            )}
          </Section>
        </Group>

        <Group>
          <Section title="Results" variant="small">
            <Card>
              <Row
                testID="round-results"
                icon="chart"
                title="Results"
                subtitle="Averages by section and question"
                chevron
                onPress={() => openRoute(ROUTES.results(id))}
              />
              <Row
                testID="round-suggestions"
                icon="comment"
                title="Suggestions"
                subtitle="What people wrote"
                chevron
                onPress={() => openRoute(ROUTES.suggestions(id))}
              />
              <Row
                ref={exportOpener}
                testID="round-export"
                icon="share"
                title="Export to Excel"
                subtitle="Every answer, one row each"
                chevron
                disabled={!online}
                onPress={() => requireOnline(() => setExportOpen(true), { toast })}
              />
            </Card>
          </Section>
        </Group>
      </>
    );
  }

  return (
    <>
      <Screen testID="survey-round-screen" navBar={navBar} onRefresh={forbidden || missing ? undefined : () => query.refetch()}>
        {body}
      </Screen>

      {forbidden || missing || detail === undefined ? null : (
        <>
          <LinkSheet
            visible={linkOpen}
            link={pickedLink}
            roundOpen={isOpen}
            opener={linkOpener}
            onClose={() => setLinkOpen(false)}
            onChanged={refresh}
            onDeleted={() => {
              setLinkOpen(false);
              refresh();
            }}
          />
          <LinkNameSheet
            visible={addOpen}
            roundId={detail.survey.id}
            onClose={() => setAddOpen(false)}
            onAdded={(link) => {
              setAddOpen(false);
              toast({ message: `Added ${link.name}` });
              refresh();
            }}
          />
          <ExportSheet visible={exportOpen} roundId={detail.survey.id} opener={exportOpener} onClose={() => setExportOpen(false)} />
        </>
      )}
    </>
  );
}
