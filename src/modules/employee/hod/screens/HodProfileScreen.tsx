import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { appendFile, discardPicked, isDenied, isPicked, pickImage } from '@/lib/files';
import { formatDate } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  ActionSheet,
  Avatar,
  Card,
  ErrorState,
  ForbiddenState,
  GlassButton,
  Group,
  NavBar,
  OfflineBanner,
  Pill,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import {
  DocumentsGroup,
  refreshEmployees,
  requestStatusChange,
  useBlockScreenCapture,
  useGo,
  useGoBack,
  type EmployeeDetail,
} from '../../shared';
import { hodStatusPath, uploadHodAvatar } from '../api';
import { NotInDepartment } from '../components/NotInDepartment';
import { useHodEmployee } from '../hooks';
import { hodKeys } from '../keys';
import { HOD_HOME, hodEditRoute } from '../routes';

/** The biggest photo the server takes is 5 MB. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTO_EDGE = 1200;

export interface HodProfileScreenProps {
  /** `users.id`, from the route. */
  id: string;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/** A value for a row: the text, or a dash when the person has none. */
function orDash(value: string | null | undefined): string {
  return value && value.trim() !== '' ? value : '–';
}

/**
 * `/m/employee/hod/[id]` (EMP-13, EMP-14): one person of the department. A header with the photo, name, staff ID and the status
 * and role pills; then Contact, Personal, Work and Documents. A person the head may change (`manageable`) has a "•••" menu: Edit,
 * Change photo, and Deactivate or Activate (never for the head's own account; the server refuses it). Deactivating asks first,
 * then shows at once and offers Undo for five seconds through the outbox (`employee.status`, path `/hod/employees/<id>/status`).
 * A person of another department is a 404 from the server: the screen says "This person is not in your department".
 */
export function HodProfileScreen({ id }: HodProfileScreenProps) {
  useBlockScreenCapture();
  const { space } = useTheme();
  const client = useQueryClient();
  const go = useGo();
  const goBack = useGoBack(HOD_HOME);
  const online = useIsOnline();
  const me = useMe();
  const hod = useCan('employee.hod');
  const query = useHodEmployee(id, hod);
  const detail = query.data;

  const [menuOpen, setMenuOpen] = useState(false);
  const moreRef = useRef<View>(null);

  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };

  // A 403 or 404 wins over cached data: TanStack Query keeps the last good answer when a refetch fails, so a person who has
  // just left the department (the notice refetches, the server answers 404) must not stay on screen from the cache. Only
  // other failures, such as a lost connection, keep showing what was loaded.
  const errorStatus = query.isError ? statusOf(query.error) : 0;
  const blocked = !hod || errorStatus === 403 || errorStatus === 404;

  if (!detail || blocked) {
    const body = (() => {
      if (!hod || errorStatus === 403) return <ForbiddenState testID="hod-forbidden" />;
      if (errorStatus === 404) return <NotInDepartment action={{ label: 'Back to employees', onPress: () => go(HOD_HOME) }} />;
      if (query.isError) {
        return (
          <ErrorState
            testID="hod-profile-error"
            title="Couldn't load this person"
            error={query.error as ErrorLike}
            onRetry={() => void query.refetch()}
            retrying={query.isRefetching}
          />
        );
      }
      return <SkeletonRow testID="hod-profile-skeleton" count={5} leading="square" card />;
    })();
    return (
      <Screen testID="hod-profile-screen" navBar={<NavBar title="Profile" leading={back} />}>
        {!online ? <OfflineBanner status="offline" /> : null}
        {body}
      </Screen>
    );
  }

  const own = me !== null && String(me.user.id) === String(detail.id);
  const active = detail.status === 'Active';

  const changePhoto = async () => {
    try {
      const picked = await pickImage({
        source: 'library',
        maxEdge: MAX_PHOTO_EDGE,
        maxBytes: MAX_PHOTO_BYTES,
        tooLargeMessage: 'That picture is too large. Choose one under 5 MB.',
      });
      if (isDenied(picked)) {
        toast({ message: 'Allow CoraFlow to use your photos in Settings, then try again.', tone: 'info' });
        return;
      }
      if (!isPicked(picked)) return;
      const form = new FormData();
      appendFile(form, 'image', picked);
      try {
        const answer = await uploadHodAvatar(detail.id, form);
        client.setQueryData(hodKeys.detail(detail.id), (page: { data: EmployeeDetail } | undefined) =>
          page ? { ...page, data: { ...page.data, avatar_url: answer.avatar_url ?? page.data.avatar_url } } : page,
        );
        refreshEmployees(client);
        toast({ message: 'Photo updated', tone: 'success' });
      } finally {
        discardPicked(picked.uri);
      }
    } catch (error) {
      toast({
        message: isApiError(error) && error.message ? error.message : "Couldn't change the photo. Check your connection.",
        tone: 'danger',
      });
    }
  };

  const toggleStatus = async () => {
    if (active) {
      const agreed = await confirm({
        title: `Deactivate ${detail.name}?`,
        message: "They won't be able to sign in until you activate them again.",
        confirmLabel: 'Deactivate',
        destructive: true,
        opener: moreRef,
      });
      if (!agreed) return;
    }
    await requestStatusChange({ client, id: detail.id, target: active ? 'Inactive' : 'Active', path: hodStatusPath(detail.id) });
  };

  const actions = [
    { label: 'Edit', onPress: () => go(hodEditRoute(detail.id)) },
    { label: 'Change photo', disabled: !online, onPress: () => void changePhoto() },
    ...(own ? [] : [{ label: active ? 'Deactivate' : 'Activate', destructive: active, onPress: () => void toggleStatus() }]),
  ];

  return (
    <Screen
      testID="hod-profile-screen"
      onRefresh={() => query.refetch()}
      navBar={
        <NavBar
          title="Profile"
          leading={back}
          trailing={
            detail.manageable ? (
              <GlassButton testID="hod-profile-more" ref={moreRef} label="•••" accessibilityLabel="More actions" onPress={() => setMenuOpen(true)} />
            ) : undefined
          }
        />
      }
    >
      {!online ? <OfflineBanner status="offline" /> : null}

      <Group>
        <Card padded>
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <Avatar name={detail.name} uri={detail.avatar_url} size={76} />
            <Text role="title2" testID="profile-name" style={{ textAlign: 'center' }}>
              {detail.name}
            </Text>
            <Text role="subhead" tone="muted" testID="profile-staff-id">
              {detail.staff_id}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }}>
              {active ? (
                <Pill tone="teal" icon="check-circle" label="Active" testID="profile-status" />
              ) : (
                <Pill tone="grey" icon="slash" label="Inactive" testID="profile-status" />
              )}
              <Pill tone="lagoon" icon="idcard" label={detail.role} testID="profile-role" />
            </View>
          </View>
        </Card>
      </Group>

      <Group>
        <Section title="Contact" variant="small">
          <Card>
            <Row icon="mail" title={orDash(detail.email)} subtitle="Email" />
            <Row icon="phone" title={orDash(detail.phone_number)} subtitle="Phone" />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Personal" variant="small">
          <Card>
            <Row icon="me" title={orDash(detail.gender)} subtitle="Gender" />
            <Row icon="cal" title={detail.birth_date ? formatDate(detail.birth_date) || '–' : '–'} subtitle="Birth date" />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Work" variant="small">
          <Card>
            <Row icon="building" title={orDash(detail.department)} subtitle="Department" />
            <Row icon="briefcase" title={orDash(detail.position)} subtitle="Position" />
            <Row icon="cal" title={detail.join_date ? formatDate(detail.join_date) || '–' : '–'} subtitle="Joined" />
          </Card>
        </Section>
      </Group>

      <DocumentsGroup
        idNo={detail.id_no}
        passportNo={detail.passport_no}
        passportExpDate={detail.passport_exp_date}
        workPermitExpDate={detail.work_permit_exp_date}
      />

      {detail.manageable ? (
        <ActionSheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={detail.name} actions={actions} opener={moreRef} />
      ) : null}
    </Screen>
  );
}
