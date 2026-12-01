import { useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Avatar, Card, EmptyState, ErrorState, ForbiddenState, Group, Section, SkeletonRow, Text, useTheme, type ErrorLike } from '@/ui';

import { setAuditRole, setFlag, setHousekeepingRole } from '../api';
import { AccessGate, Frame, PERMISSIONS_ROUTE } from '../components/Frame';
import { FlagSwitchRow } from '../components/FlagSwitchRow';
import { HistoryRow } from '../components/HistoryRow';
import { RolePicker } from '../components/RolePicker';
import { isForbidden, isNotFound, patchPersonCache, refreshAfterPersonWrite, useCatalog, useHistory, usePerson } from '../hooks';
import { flagsOn, workLine, type Person } from '../schemas';

/** A route param that is a database id: digits only (anything else is "not found" without asking the server). */
function validId(id: string | undefined): string | null {
  return typeof id === 'string' && /^[0-9]{1,18}$/.test(id) ? id : null;
}

/**
 * `/m/settings/permissions/user/[id]`: one person's permissions. It loads `GET /admin/permissions/users/{id}`, never the
 * list, so it opens straight from an employee profile. The 18 permissions are switches that save as they are flipped; under
 * them the two role pickers and the person's history.
 */
export function PersonScreen({ id }: { id: string | undefined }) {
  return (
    <AccessGate title="Permissions" backTo={PERMISSIONS_ROUTE}>
      <PersonBody id={validId(id)} />
    </AccessGate>
  );
}

function PersonBody({ id }: { id: string | null }) {
  const { space } = useTheme();
  const person = usePerson(id);
  const catalog = useCatalog(id !== null);
  const history = useHistory(id);

  const refresh = async () => {
    await Promise.all([person.refetch(), history.refetch()]);
  };

  return (
    <Frame title="Permissions" testID="permissions-person-screen" onRefresh={id === null ? undefined : refresh}>
      {id === null ? (
        <NotFound />
      ) : person.data !== undefined ? (
        <Loaded id={id} person={person.data} catalog={catalog} history={history} />
      ) : person.isError ? (
        isNotFound(person.error) ? (
          <NotFound />
        ) : isForbidden(person.error) ? (
          <Group>
            <ForbiddenState />
          </Group>
        ) : (
          <Group>
            <ErrorState
              testID="permissions-person-error"
              title="Couldn't load this person"
              error={person.error as ErrorLike}
              onRetry={() => void person.refetch()}
              retrying={person.isFetching}
            />
          </Group>
        )
      ) : person.fetchStatus === 'paused' ? (
        <Group>
          <ErrorState
            testID="permissions-person-error"
            title="Couldn't load this person"
            error={{ code: 'network', status: 0 }}
            onRetry={() => void person.refetch()}
            retrying={false}
          />
        </Group>
      ) : (
        <Group testID="permissions-person-loading">
          <SkeletonRow count={1} leading="circle" card />
          <View style={{ height: space.xxl }} />
          <SkeletonRow count={6} leading="none" card />
        </Group>
      )}
    </Frame>
  );
}

function NotFound() {
  return (
    <Group>
      <EmptyState
        testID="permissions-person-not-found"
        icon="people"
        tone="fill"
        title="We can't find that person"
        message="They may have been removed. Go back and pick someone from the list."
      />
    </Group>
  );
}

interface LoadedProps {
  id: string;
  person: Person;
  catalog: ReturnType<typeof useCatalog>;
  history: ReturnType<typeof useHistory>;
}

function Loaded({ id, person, catalog, history }: LoadedProps) {
  const { space } = useTheme();
  const client = useQueryClient();
  const online = useIsOnline();
  const flags = catalog.data?.flags ?? [];
  const on = flagsOn(person);
  const line = workLine(person);

  /** Saves one flag. Resolves when the server accepted it; the cached person takes only that flag from the answer. */
  const saveFlag = async (flag: string, next: boolean) => {
    const answer = await setFlag(id, flag, next);
    patchPersonCache(client, id, (old) => ({ ...old, flags: { ...old.flags, [flag]: answer.flags[flag] ?? next } }));
    void refreshAfterPersonWrite(client);
  };

  const saveAuditRole = async (role: string | null) => {
    const answer = await setAuditRole(id, role);
    patchPersonCache(client, id, (old) => ({ ...old, audit_role: answer.audit_role }));
    void refreshAfterPersonWrite(client);
  };

  const saveHousekeepingRole = async (role: string | null) => {
    const answer = await setHousekeepingRole(id, role);
    patchPersonCache(client, id, (old) => ({ ...old, housekeeping_role: answer.housekeeping_role }));
    void refreshAfterPersonWrite(client);
  };

  return (
    <>
      <Group>
        <Card padded testID="permissions-person-header">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
            <Avatar name={person.name} uri={person.avatar_url} size={64} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text role="title2" tone="lagoon" accessibilityRole="header">
                {person.name}
              </Text>
              {line !== '' ? (
                <Text role="subhead" tone="muted">
                  {line}
                </Text>
              ) : null}
              {person.position ? (
                <Text role="caption" tone="muted">
                  {person.position}
                </Text>
              ) : null}
            </View>
          </View>
        </Card>
      </Group>

      <Group footer="A switch saves as soon as you flip it. People see the change the next time their app refreshes.">
        <Section title="Permissions" variant="small" aside={`${on} on`}>
          {flags.length > 0 ? (
            <Card separatorInset={16} testID="permissions-flags">
              {flags.map((flag) => (
                <FlagSwitchRow key={flag.key} flag={flag} value={person.flags[flag.key] === true} disabled={!online} onSave={(next) => saveFlag(flag.key, next)} />
              ))}
            </Card>
          ) : catalog.isError ? (
            <ErrorState
              testID="permissions-flags-error"
              title="Couldn't load the permissions"
              error={catalog.error as ErrorLike}
              onRetry={() => void catalog.refetch()}
              retrying={catalog.isFetching}
            />
          ) : catalog.fetchStatus === 'paused' ? (
            // No connection and no saved catalog: say so with "Try again" instead of a skeleton that never ends.
            <ErrorState
              testID="permissions-flags-error"
              title="Couldn't load the permissions"
              error={{ code: 'network', status: 0 }}
              onRetry={() => void catalog.refetch()}
              retrying={false}
            />
          ) : (
            <SkeletonRow testID="permissions-flags-loading" count={6} leading="none" card />
          )}
        </Section>
      </Group>

      <Group footer="Roles are separate from the permissions above. Choose None to take a role away.">
        <Section title="Roles" variant="small">
          <Card separatorInset={16} testID="permissions-roles">
            <RolePicker
              testID="permissions-audit-role"
              icon="clip"
              title="Audit role"
              subtitle={person.name}
              value={person.audit_role}
              options={catalog.data?.audit_roles ?? []}
              disabled={!online || catalog.data === undefined}
              onSave={saveAuditRole}
            />
            <RolePicker
              testID="permissions-housekeeping-role"
              icon="hk"
              title="Housekeeping role"
              subtitle={person.name}
              value={person.housekeeping_role}
              options={catalog.data?.housekeeping_roles ?? []}
              disabled={!online || catalog.data === undefined}
              onSave={saveHousekeepingRole}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="History" variant="small" aside={history.data && history.data.length > 0 ? `Latest ${history.data.length}` : undefined}>
          {history.data !== undefined ? (
            history.data.length > 0 ? (
              <Card separatorInset={16} testID="permissions-history">
                {history.data.map((entry) => (
                  <HistoryRow key={entry.id} entry={entry} />
                ))}
              </Card>
            ) : (
              <EmptyState testID="permissions-history-empty" icon="history" tone="fill" title="No changes yet" message="Changes to this person's permissions will be listed here." />
            )
          ) : history.isError ? (
            <ErrorState
              testID="permissions-history-error"
              title="Couldn't load the history"
              error={history.error as ErrorLike}
              onRetry={() => void history.refetch()}
              retrying={history.isFetching}
            />
          ) : history.fetchStatus === 'paused' ? (
            <ErrorState
              testID="permissions-history-error"
              title="Couldn't load the history"
              error={{ code: 'network', status: 0 }}
              onRetry={() => void history.refetch()}
              retrying={false}
            />
          ) : (
            <SkeletonRow testID="permissions-history-loading" count={3} leading="none" card />
          )}
        </Section>
      </Group>
    </>
  );
}
