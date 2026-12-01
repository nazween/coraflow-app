import React, { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import type { ApiPage } from '@/lib/query';

import { Banner, Card, EmptyState, Group, NavBar, Row, Section, SkeletonRow, Widget, WidgetGrid, useTheme, type IconName } from '@/ui';

import { statusOf } from '../../rooms/status';
import { SLOTS, type Slot } from '../../schemas';
import { AdminBoard, BACK, BoardWaiting } from '../components/AdminScreen';
import { DayStepper } from '../components/DayStepper';
import { VisitPill } from '../components/StatusPills';
import { useAdminAllowed, useDashboard } from '../hooks';
import { dashboardKey, roomsKey } from '../keys';
import { ATTENDANTS_ROUTE, LOG_STATUS_ROUTE, MINIBAR_ROUTE, REPORTS_ROUTE, ROOMS_ROUTE, dayOf, open, roomsRoute, visitRoute } from '../navigation';
import { dashboardWidgets, groupVisitsByRoom, rolloverMessage, roomStatusLabel, serviceLine, type AdminVisit, type Dashboard, type RoomGroup, type RoomsBoard, type Summary, type WidgetKey } from '../schemas';

export interface DashboardScreenProps {
  /** `?date=YYYY-MM-DD`: the day to show. Anything else, or nothing, is the service day (the server decides which day that is). */
  date?: string | string[] | null;
}

const SLOT_LABEL: Record<Slot, string> = { morning: 'Morning', evening: 'Evening' };

/** Where the count cards lead: the rooms board, opened with that status. */
const WIDGET_ICONS: Record<WidgetKey, IconName> = { done: 'check-circle', in_progress: 'clock', not_serviced: 'moon', total: 'hk' };

/** The links of the dashboard, in the order of the acceptance list. */
export const LINKS: readonly { key: string; label: string; subtitle: string; icon: IconName; route: string }[] = [
  { key: 'rooms', label: 'Rooms', subtitle: 'Status, services, notes and Minibar of every room', icon: 'bed', route: ROOMS_ROUTE },
  { key: 'attendants', label: 'Attendants', subtitle: 'The team, their rooms and the reminders', icon: 'people', route: ATTENDANTS_ROUTE },
  { key: 'minibar', label: 'Minibar', subtitle: 'Refills by room', icon: 'bottle', route: MINIBAR_ROUTE },
  { key: 'log-status', label: 'Log status', subtitle: 'Who has logged their rooms', icon: 'calcheck', route: LOG_STATUS_ROUTE },
  { key: 'reports', label: 'Reports', subtitle: 'In Housekeeping Command', icon: 'chart', route: REPORTS_ROUTE },
];

type WidgetState = 'ready' | 'loading' | 'error';

/**
 * The four count cards (ADDITIONS.md section 3: one number, one label, one caption, one tap target that opens the rooms board). The rooms
 * board is always the service day, so the cards open it only while the service day is shown (`linked`); on another day they are numbers.
 */
function Widgets({ summary, state, onRetry, linked }: { summary: Summary | null; state: WidgetState; onRetry: () => void; linked: boolean }) {
  const widgets = summary ? dashboardWidgets(summary) : dashboardWidgets({ total: 0, completed: 0, in_progress: 0, dnd: 0, double_lock: 0, refused: 0, refused_items: 0, dnd_refused: 0 });
  return (
    <WidgetGrid testID="hk-admin-widgets">
      {widgets.map((widget) => (
        <Widget
          key={widget.key}
          testID={`hk-admin-widget-${widget.key}`}
          icon={WIDGET_ICONS[widget.key]}
          label={widget.label}
          value={state === 'ready' ? widget.value : undefined}
          caption={state === 'ready' ? widget.caption : undefined}
          state={state}
          // A service that was not done needs a look: the mockup's warm icon square (the Admin Home's "Ledger alerts").
          attention={state === 'ready' && widget.key === 'not_serviced' && widget.value > 0}
          opens={state === 'error' || !linked ? undefined : 'Rooms'}
          // Three cards open the board with their status; Total opens the whole board. A card that failed is the retry.
          onPress={state === 'error' ? onRetry : linked ? () => open(widget.key === 'total' ? ROOMS_ROUTE : roomsRoute(widget.key)) : undefined}
        />
      ))}
    </WidgetGrid>
  );
}

function Links() {
  return (
    <Group>
      <Section variant="small" title="Open">
        <Card>
          {LINKS.map((link) => (
            <Row key={link.key} testID={`hk-admin-link-${link.key}`} icon={link.icon} title={link.label} subtitle={link.subtitle} onPress={() => open(link.route)} />
          ))}
        </Card>
      </Section>
    </Group>
  );
}

/** One room of the list: the room, and a row for each service with its status. A row with a visit opens the editor. */
export function RoomGroupCard({ group }: { group: RoomGroup }) {
  const roomNo = group.room_no;
  const guests = group.pax !== null && group.pax > 0 ? `${group.pax} ${group.pax === 1 ? 'guest' : 'guests'}` : null;
  const subtitle = [roomStatusLabel(group.status), guests].filter((part): part is string => part !== null).join(' · ');
  return (
    <Card testID={`hk-admin-room-${roomNo}`}>
      <Row icon="bed" title={`Room ${roomNo}`} subtitle={subtitle || undefined} />
      {SLOTS.map((slot) => {
        const visit: AdminVisit | null = group.services[slot];
        const label = SLOT_LABEL[slot];
        return (
          <Row
            key={slot}
            testID={`hk-admin-room-${roomNo}-${slot}`}
            title={label}
            subtitle={visit ? serviceLine(visit) : 'No visit yet'}
            trailing={<VisitPill visit={visit} />}
            onPress={visit ? () => open(visitRoute(visit.id)) : undefined}
            accessibilityLabel={visit ? `${label}, ${statusOf(visit).label}. Opens the visit of room ${roomNo}.` : `${label}, To do. No visit yet.`}
          />
        );
      })}
    </Card>
  );
}

/**
 * `/m/hk/admin` (HK-12): the dashboard of one day. The date stepper starts on the service day (never tomorrow's after 22:00); under it
 * the four counts, the links to the other admin screens, and the visits by room with the status of the morning and the evening service.
 * The rollover banner "Day rollover is overdue" shows when the server sends it.
 *
 * States: a skeleton with the footprint of the cards; the error with "Try again" (the count cards say "Couldn't load" and are the retry
 * too); an empty day; offline (what was read stays, with the banner); and forbidden without `hk.admin` or on a 403.
 */
/**
 * The service day, as far as the phone knows it: the day of the default answer (no date asked), else the day a cached default dashboard
 * or the rooms board (always the service day) named. Null while it is not known.
 */
function useServiceDay(picked: string | null, answered: string | null): string | null {
  const client = useQueryClient();
  if (picked === null) return answered;
  return client.getQueryData<ApiPage<Dashboard>>(dashboardKey(null))?.data?.date || client.getQueryData<ApiPage<RoomsBoard>>(roomsKey())?.data?.date || null;
}

export function DashboardScreen({ date }: DashboardScreenProps = {}) {
  const { space } = useTheme();
  const allowed = useAdminAllowed();
  const [picked, setPicked] = useState<string | null>(() => dayOf(Array.isArray(date) ? date[0] : date));
  const query = useDashboard(picked, allowed);
  const retry = () => {
    void query.refetch();
  };
  const navBar = <NavBar testID="hk-admin-nav" title="Housekeeping admin" largeTitle leading={BACK} />;
  // The day on screen: the one that was picked, else the day the server answered (the service day).
  const shown = picked ?? query.data?.date ?? null;
  const serviceDay = useServiceDay(picked, query.data?.date ?? null);
  // The count cards open the rooms board only for the service day: the board has no other day.
  const linked = picked === null || (serviceDay !== null && picked === serviceDay);
  const stepper = <DayStepper testID="hk-admin-date" value={shown} onChange={setPicked} onReset={picked !== null ? () => setPicked(null) : undefined} />;
  const notice = query.data?.rollover_notice ?? null;
  // The banner and the stepper always sit at the same place in the tree: a banner that appears never remounts the stepper.
  const controls = (
    <Group>
      <View>
        {notice ? <Banner testID="hk-admin-rollover" tone="warn" icon="clock" title="Day rollover is overdue" message={rolloverMessage(notice)} /> : null}
      </View>
      <View style={{ height: notice ? space.md : 0 }} />
      {stepper}
    </Group>
  );

  return (
    <AdminBoard
      testID="hk-admin-dashboard"
      navBar={navBar}
      allowed={allowed}
      query={query}
      errorTitle="Couldn't load the dashboard"
      controls={controls}
      waiting={(mode) => (
        <View>
          <Group>
            <Widgets summary={null} state={mode === 'error' ? 'error' : 'loading'} onRetry={retry} linked={linked} />
          </Group>
          <Links />
          {mode === 'loading' ? (
            <Group testID="hk-admin-loading">
              <SkeletonRow count={4} card lines={2} accessibilityLabel="Loading the visits" />
            </Group>
          ) : (
            <BoardWaiting query={query} testID="hk-admin-dashboard" title="Couldn't load the dashboard" mode={mode} skeleton={null} />
          )}
        </View>
      )}
    >
      {(data) => {
        const groups = groupVisitsByRoom(data.visits);
        const count = data.visits.length;
        return (
          <View>
            <Group>
              <Widgets summary={data.summary} state="ready" onRetry={retry} linked={linked} />
            </Group>
            <Links />
            <Group>
              <Section title="Visits by room" aside={`${count} ${count === 1 ? 'visit' : 'visits'}`}>
                {groups.length === 0 ? (
                  <EmptyState testID="hk-admin-empty" icon="hk" title="No visits on this day" message="Visits appear here as attendants start a room." />
                ) : (
                  <View testID="hk-admin-rooms" style={{ gap: space.md }}>
                    {groups.map((group) => (
                      <RoomGroupCard key={group.room_no} group={group} />
                    ))}
                  </View>
                )}
              </Section>
            </Group>
          </View>
        );
      }}
    </AdminBoard>
  );
}
