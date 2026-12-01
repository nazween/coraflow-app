/**
 * Users and roles. Read only, and only with `audit.settings`. Staff ids are not shown. There is no user editor.
 */
import React from 'react';

import { useApiQuery } from '@/lib/query';
import { Card, EmptyState, ForbiddenState, Group, Row, Section, Text } from '@/ui';

import { useGoBack } from '../../core/hooks';
import { auditKeys } from '../../keys';
import type { AuditUser } from '../../schemas';
import { fetchPortalUsers, fetchRoles } from '../api';
import { InsightFrame, LoadBlock } from '../components/Parts';
import { humanize } from '../format';
import { useInsightAccess } from '../hooks';
import { SETTINGS_ROUTE } from '../routes';
import type { AuditRole, RolesAnswer } from '../schemas';

function personLine(user: AuditUser): string {
  const department = user.department?.trim() ?? '';
  const role = user.audit_role_label?.trim() || user.audit_role?.trim() || user.role_name?.trim() || '';
  return [department, role].filter((part) => part !== '').join(' · ');
}

function permissionLine(role: AuditRole): string {
  if (role.permissions.length === 0) return 'No permissions';
  return role.permissions.map((permission) => (role.readOnly.includes(permission) ? `${humanize(permission)} (read only)` : humanize(permission))).join(', ');
}

function UsersBody() {
  const goBack = useGoBack(SETTINGS_ROUTE);
  // Every portal user with a staff ID and an e-mail address: kept in memory only, never written to disk.
  const users = useApiQuery(auditKeys.settings('portal_users'), ({ signal }) => fetchPortalUsers(signal), { persist: false });
  const roles = useApiQuery(auditKeys.settings('roles'), ({ signal }) => fetchRoles(signal));
  const refresh = () => Promise.all([users.refetch(), roles.refetch()]);

  return (
    <InsightFrame title="Users and roles" testID="audit-users" onBack={goBack} onRefresh={refresh} refreshing={users.isRefetching || roles.isRefetching}>
      <LoadBlock query={users} title="Couldn't load users" testID="audit-users-people">
        {(people) => (
          <Group testID="audit-users-list">
            <Section title="Users" variant="small" />
            {people.length === 0 ? (
              <EmptyState testID="audit-users-empty" icon="people" title="No audit users yet" />
            ) : (
              <Card>
                {people.map((user) => (
                  <Row key={user.id} icon="people" title={user.name} subtitle={personLine(user)} accessibilityLabel={`${user.name}. ${personLine(user)}`} />
                ))}
              </Card>
            )}
          </Group>
        )}
      </LoadBlock>
      <LoadBlock<RolesAnswer> query={roles} title="Couldn't load roles" testID="audit-users-roles">
        {(answer) => (
          <Group testID="audit-roles-list" footer="Roles are read only here.">
            <Section title="Roles" variant="small" />
            {answer.roles.length === 0 ? (
              <EmptyState icon="people" title="No roles yet" />
            ) : (
              answer.roles.map((role) => (
                <Card key={role.name} style={{ marginTop: 12 }}>
                  <Row icon="people" title={role.label} subtitle={role.editable ? role.description : [role.description, 'System role'].filter((part) => part !== '').join(' · ')} accessibilityLabel={role.editable ? role.label : `${role.label}, system role`} />
                  <Text tone="muted" style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
                    {permissionLine(role)}
                  </Text>
                </Card>
              ))
            )}
          </Group>
        )}
      </LoadBlock>
    </InsightFrame>
  );
}

export function UsersScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(SETTINGS_ROUTE);
  if (!access.access || !access.settings) {
    return (
      <InsightFrame title="Users and roles" onBack={goBack} testID="audit-users">
        <Group>
          <ForbiddenState testID="audit-users-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return <UsersBody />;
}
