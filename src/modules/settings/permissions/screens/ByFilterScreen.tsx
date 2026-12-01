import { useQueryClient } from '@tanstack/react-query';
import React, { useRef, useState } from 'react';
import type { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Button, Card, ErrorState, Group, Row, Section, Segmented, SkeletonRow, Text, confirm, haptic, toast, useTheme, type ErrorLike } from '@/ui';

import { setByFilter, writeFailureMessage, type FilterType } from '../api';
import { ChoiceSheet } from '../components/ChoiceSheet';
import { FlagPickerSheet } from '../components/FlagPickerSheet';
import { AccessGate, Frame, PERMISSIONS_ROUTE, useGoBack } from '../components/Frame';
import { refreshPermissions, useCatalog, useFilterPreview } from '../hooks';
import { changeQuestion, describePermissions, peopleCount, permissionsCount } from '../schemas';

/** "3 to turn on · 1 to turn off", or "Choose" when nothing is picked yet: the value of the Permissions row. */
export function permissionsSummary(permissions: Readonly<Record<string, boolean>>): string {
  const on = Object.values(permissions).filter((value) => value === true).length;
  const off = Object.values(permissions).filter((value) => value === false).length;
  if (on + off === 0) return 'Choose';
  return [on > 0 ? `${permissionsCount(on)} on` : '', off > 0 ? `${permissionsCount(off)} off` : ''].filter((part) => part !== '').join(' · ');
}

/**
 * `/m/settings/permissions/by-filter`: change permissions for everybody in a department, or everybody with a role. The steps
 * are in the order of the screen: pick department or role, pick the value, see how many people that reaches (the preview),
 * choose the permissions, and confirm "Change N people?" with that count before anything is written.
 */
export function ByFilterScreen() {
  return (
    <AccessGate title="Change by filter" backTo={PERMISSIONS_ROUTE}>
      <ByFilterBody />
    </AccessGate>
  );
}

function ByFilterBody() {
  const { space } = useTheme();
  const client = useQueryClient();
  const online = useIsOnline();
  const back = useGoBack(PERMISSIONS_ROUTE);
  const catalog = useCatalog();
  const [type, setType] = useState<FilterType>('department');
  const [value, setValue] = useState('');
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [valueOpen, setValueOpen] = useState(false);
  const [flagsOpen, setFlagsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const valueRef = useRef<View>(null);
  const flagsRef = useRef<View>(null);

  const preview = useFilterPreview(type, value);
  const flags = catalog.data?.flags ?? [];
  const names = (type === 'department' ? catalog.data?.departments : catalog.data?.roles) ?? [];
  const noun = type === 'department' ? 'department' : 'role';
  const count = preview.data?.count;
  const chosen = Object.keys(permissions).length;
  const ready = value !== '' && typeof count === 'number' && count > 0 && chosen > 0;

  const review = async () => {
    if (typeof count !== 'number') return;
    const question = changeQuestion(count);
    const yes = await confirm({
      title: question,
      message: `${describePermissions(permissions, flags)} This reaches everyone in the ${noun} "${value}". Everything else stays as it is.`,
      confirmLabel: question.replace(/\?$/, ''),
    });
    if (!yes) return;
    setBusy(true);
    try {
      const answer = await setByFilter(type, value, permissions);
      toast({ message: `Updated ${peopleCount(answer.updated)}.` });
      void refreshPermissions(client);
      back();
    } catch (error) {
      haptic('error');
      toast({ message: writeFailureMessage(error), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Frame title="Change by filter" testID="permissions-by-filter-screen">
      <Group footer="Everyone in the department or role who is not inactive is changed in one go.">
        <Text role="body" tone="muted">
          Change permissions for a whole department, or for everyone with a role.
        </Text>
      </Group>

      <Group>
        <Section title="Who" variant="small">
          <Segmented
            testID="by-filter-type"
            accessibilityLabel="Change people by"
            options={[
              { value: 'department', label: 'Department' },
              { value: 'role', label: 'Role' },
            ]}
            value={type}
            onChange={(next) => {
              setType(next as FilterType);
              setValue('');
            }}
            disabled={busy}
          />
          <Card separatorInset={16} style={{ marginTop: space.md }}>
            <Row
              ref={valueRef}
              testID="by-filter-value"
              title={type === 'department' ? 'Department' : 'Role'}
              value={value === '' ? 'Choose' : value}
              accessibilityLabel={`${type === 'department' ? 'Department' : 'Role'}, ${value === '' ? 'not chosen' : value}`}
              accessibilityHint={`Choose a ${noun}`}
              disabled={busy}
              onPress={() => setValueOpen(true)}
            />
          </Card>
        </Section>
      </Group>

      {value !== '' ? (
        <Group>
          <Section title="Who it reaches" variant="small">
            {preview.data !== undefined ? (
              <Card padded testID="by-filter-preview">
                <Text role="title2" tone="lagoon" tabular testID="by-filter-count" accessibilityLiveRegion="polite">
                  {peopleCount(preview.data.count)}
                </Text>
                <Text role="caption" tone="muted">
                  {preview.data.count === 0 ? `No one is in this ${noun} who is not inactive.` : `Everyone who is not inactive in the ${noun} "${value}".`}
                </Text>
              </Card>
            ) : preview.isError ? (
              <ErrorState
                testID="by-filter-preview-error"
                title="Couldn't count the people"
                error={preview.error as ErrorLike}
                onRetry={() => void preview.refetch()}
                retrying={preview.isFetching}
              />
            ) : preview.fetchStatus === 'paused' ? (
              // No connection: the count cannot be asked for, so say so with "Try again" instead of a skeleton that never ends.
              <ErrorState
                testID="by-filter-preview-error"
                title="Couldn't count the people"
                error={{ code: 'network', status: 0 }}
                onRetry={() => void preview.refetch()}
                retrying={false}
              />
            ) : (
              <SkeletonRow testID="by-filter-preview-loading" count={1} leading="none" lines={2} card />
            )}
          </Section>
        </Group>
      ) : null}

      <Group>
        <Section title="Permissions" variant="small">
          <Card separatorInset={16}>
            <Row
              ref={flagsRef}
              testID="by-filter-flags"
              title="Permissions to change"
              value={permissionsSummary(permissions)}
              accessibilityLabel={`Permissions to change, ${permissionsSummary(permissions)}`}
              disabled={busy}
              onPress={() => setFlagsOpen(true)}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Button
          testID="by-filter-review"
          label="Review change"
          block
          loading={busy}
          disabled={!ready || !online}
          onPress={() => void review()}
        />
      </Group>

      <ChoiceSheet
        testID="by-filter-value-sheet"
        visible={valueOpen}
        onClose={() => setValueOpen(false)}
        title={type === 'department' ? 'Department' : 'Role'}
        noneLabel={type === 'department' ? 'No department chosen' : 'No role chosen'}
        options={names.map((name) => ({ value: name, label: name }))}
        selected={value}
        loading={catalog.isPending}
        opener={valueRef}
        onPick={(next) => {
          setValue(next);
          setValueOpen(false);
        }}
      />
      <FlagPickerSheet
        testID="by-filter-flag-sheet"
        visible={flagsOpen}
        onClose={() => setFlagsOpen(false)}
        flags={flags}
        loading={catalog.isPending}
        title="Permissions to change"
        subtitle="Nothing is written until you confirm"
        submitLabel="Use these permissions"
        onSubmit={(next) => {
          setPermissions(next);
          setFlagsOpen(false);
        }}
        opener={flagsRef}
      />
    </Frame>
  );
}
