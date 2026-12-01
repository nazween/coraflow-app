import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { formatDate } from '@/lib/format';
import { isApiError } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { appendFile, discardPicked, isDenied, isPicked, pickImage } from '@/lib/files';
import { useCan } from '@/lib/modules';
import { getRegistry } from '@/lib/modules/installed';
import { useIsOnline } from '@/lib/net';
import {
  ActionSheet,
  Avatar,
  Card,
  EmptyState,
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

import { uploadEmployeeAvatar } from '../api';
import { DocumentsGroup } from '../components/DocumentsGroup';
import { useBlockScreenCapture, useEmployee } from '../hooks';
import { employeeKeys } from '../keys';
import { EMPLOYEE_HOME, refreshEmployees, useGo, useGoBack } from '../navigation';
import type { EmployeeDetail } from '../schemas';
import { requestStatusChange } from '../status';
import { DeleteEmployeeSheet } from './DeleteEmployeeSheet';
import { ResetPasswordSheet } from './ResetPasswordSheet';

/** The biggest photo the server takes is 5 MB. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTO_EDGE = 1200;

export interface ProfileScreenProps {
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
 * One person (EMP-05, EMP-06): a header with the photo, name, staff ID and the status and role pills; then Contact, Personal,
 * Work, Access (rows to the sign-in, permission, WiFi and City Ledger screens of other modules) and Documents. A person who
 * may be changed (`manageable`) gets a "•••" menu: Edit, Change photo, Reset password, Deactivate or Activate, Delete.
 */
export function ProfileScreen({ id }: ProfileScreenProps) {
  useBlockScreenCapture();
  const { space } = useTheme();
  const client = useQueryClient();
  const go = useGo();
  const goBack = useGoBack();
  const online = useIsOnline();
  const me = useMe();
  const query = useEmployee(id);
  const detail = query.data;

  const canSignin = useCan('signin_admin.access');
  const canPermissions = useCan('settings.access');

  const [menuOpen, setMenuOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const moreRef = useRef<View>(null);

  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };

  const body = (() => {
    if (gone) return <SkeletonRow testID="profile-gone" count={3} leading="circle" card />;
    if (detail) return null;
    if (query.isError) {
      const status = statusOf(query.error);
      if (status === 403) return <ForbiddenState testID="profile-forbidden" />;
      if (status === 404) {
        return (
          <EmptyState
            testID="profile-not-found"
            title="We can't find that person"
            message="They may have been deleted."
            icon="people"
            tone="sand"
            action={{ label: 'Back to employees', onPress: () => go(EMPLOYEE_HOME) }}
          />
        );
      }
      return (
        <ErrorState
          testID="profile-error"
          title="Couldn't load this person"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    }
    return <SkeletonRow testID="profile-skeleton" count={5} leading="square" card />;
  })();

  if (!detail || gone) {
    return (
      <Screen testID="employee-profile-screen" navBar={<NavBar title="Profile" leading={back} />}>
        {!online ? <OfflineBanner status="offline" /> : null}
        {body}
      </Screen>
    );
  }

  const own = me !== null && String(me.user.id) === String(detail.id);
  const manageable = detail.manageable;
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
        const answer = await uploadEmployeeAvatar(detail.id, form);
        client.setQueryData(employeeKeys.detail(detail.id), (page: { data: EmployeeDetail } | undefined) =>
          page ? { ...page, data: { ...page.data, avatar_url: answer.avatar_url ?? page.data.avatar_url } } : page,
        );
        refreshEmployees(client);
        toast({ message: 'Photo updated', tone: 'success' });
      } finally {
        discardPicked(picked.uri);
      }
    } catch (error) {
      toast({ message: isApiError(error) && error.message ? error.message : "Couldn't change the photo. Check your connection.", tone: 'danger' });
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
    await requestStatusChange({ client, id: detail.id, target: active ? 'Inactive' : 'Active' });
  };

  const actions = [
    { label: 'Edit', onPress: () => go(`/m/employee/${detail.id}/edit`) },
    { label: 'Change photo', disabled: !online, onPress: () => void changePhoto() },
    { label: 'Reset password', disabled: !online, onPress: () => setResetOpen(true) },
    ...(own ? [] : [{ label: active ? 'Deactivate' : 'Activate', destructive: active, onPress: () => void toggleStatus() }]),
    ...(own ? [] : [{ label: 'Delete', destructive: true, disabled: !online, onPress: () => setDeleteOpen(true) }]),
  ];

  // The rows to other modules. Each is shown only when the person may use its target and the answer says it applies.
  const cityLedgerRoute = detail.sections.city_ledger
    ? getRegistry().resolveWebUrl(`/admin/city-ledger/staff/${encodeURIComponent(detail.staff_id)}`)
    : null;
  const accessRows = [
    canSignin ? { key: 'signin', icon: 'key' as const, title: 'Sign-in methods', route: `/m/signin_admin/${detail.id}` } : null,
    canPermissions
      ? { key: 'permissions', icon: 'lock' as const, title: 'Permissions', route: `/m/settings/permissions/user/${detail.id}` }
      : null,
    detail.sections.wifi
      ? { key: 'wifi', icon: 'wifi' as const, title: 'WiFi access', route: `/m/wifi/admin/user/${encodeURIComponent(detail.staff_id)}` }
      : null,
    cityLedgerRoute ? { key: 'city-ledger', icon: 'coins' as const, title: 'City ledger', route: cityLedgerRoute } : null,
  ].filter((row): row is NonNullable<typeof row> => row !== null);

  return (
    <Screen
      testID="employee-profile-screen"
      onRefresh={() => query.refetch()}
      navBar={
        <NavBar
          title="Profile"
          leading={back}
          trailing={
            manageable ? (
              <GlassButton testID="profile-more" ref={moreRef} label="•••" accessibilityLabel="More actions" onPress={() => setMenuOpen(true)} />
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

      {accessRows.length > 0 ? (
        <Group testID="access-group">
          <Section title="Access" variant="small">
            <Card>
              {accessRows.map((row) => (
                <Row key={row.key} testID={`profile-access-${row.key}`} icon={row.icon} title={row.title} onPress={() => go(row.route)} />
              ))}
            </Card>
          </Section>
        </Group>
      ) : null}

      <DocumentsGroup
        idNo={detail.id_no}
        passportNo={detail.passport_no}
        passportExpDate={detail.passport_exp_date}
        workPermitExpDate={detail.work_permit_exp_date}
      />

      {manageable ? (
        <>
          <ActionSheet
            visible={menuOpen}
            onClose={() => setMenuOpen(false)}
            title={detail.name}
            actions={actions}
            opener={moreRef}
          />
          <ResetPasswordSheet visible={resetOpen} onClose={() => setResetOpen(false)} employee={detail} opener={moreRef} />
          <DeleteEmployeeSheet
            visible={deleteOpen}
            onClose={() => setDeleteOpen(false)}
            employee={detail}
            opener={moreRef}
            onDeleted={() => {
              setGone(true);
              client.removeQueries({ queryKey: employeeKeys.detail(detail.id) });
              refreshEmployees(client);
              goBack();
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}
