import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import { isApiError, type ApiMeta } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice, useApiQuery } from '@/lib/query';
import {
  ActionSheet,
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  Group,
  NavBar,
  Screen,
  SkeletonRow,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import { deleteDepartment, fetchDepartments, isInUse, staffCountOf } from '../api';
import { DepartmentRow, peopleLabel } from '../components/DepartmentRow';
import { DepartmentSheet } from '../components/DepartmentSheet';
import { departmentKeys, departmentNoticeKeys } from '../keys';
import type { Department, RenamedDepartment } from '../schemas';

type Opener = SheetProps['opener'];

/** The department a row was pressed for, and the row to return screen reader focus to. */
interface Picked {
  department: Department;
  opener: Opener;
}

/** What the sheet is for: a new department (`department` null) or a rename. */
interface SheetTarget {
  department: Department | null;
  opener: Opener;
}

/** "3 people still carry the old name. Update them from their profiles." (the rename banner). */
export function oldNameSentence(count: number): string {
  const who = count === 1 ? '1 person still carries' : `${count} people still carry`;
  return `${who} the old name. Update them from their profiles.`;
}

/** "3 people are still in Front Office." (the second question of a delete). */
function stillInSentence(count: number, name: string): string {
  return `${count === 1 ? '1 person is' : `${count} people are`} still in ${name}.`;
}

/** Back to where the screen was opened from; with nothing under it (a link or a push), to the Home tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/home');
}

/**
 * Departments (DEPT-01 to DEPT-04): every department with "N people", add with "+", and Rename or Delete from the
 * action sheet of a row. Only a person with `department.manage` sees more than the "no access" card. Every change needs
 * a connection: while offline the controls are grey and a banner says so, and the saved list stays readable.
 *
 * Rename changes the list only: people keep the old department name until their profiles are updated, so the answer's
 * `staff_on_old_name` shows as a banner. Delete asks first; when the server says people are still in the department
 * (409 `in_use`) a second question names how many, and only a yes repeats the request with `force=true`.
 */
export function DepartmentsScreen() {
  const canManage = useCan('department.manage');
  const online = useIsOnline();
  const client = useQueryClient();
  const { space } = useTheme();

  const query = useApiQuery<Department[], ApiMeta>(departmentKeys.list(), ({ signal }) => fetchDepartments(signal), {
    enabled: canManage,
  });

  const [picked, setPicked] = useState<Picked | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [target, setTarget] = useState<SheetTarget>({ department: null, opener: null });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [staleNames, setStaleNames] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const deleting = useRef(false);
  const addButton = useRef<View>(null);

  const refresh = () => {
    void invalidateForNotice(client, departmentNoticeKeys());
  };

  // --- add and rename ---------------------------------------------------------------------------------------------

  const openAdd = () => {
    setTarget({ department: null, opener: addButton });
    setSheetOpen(true);
  };

  const openRename = (department: Department, opener: Opener) => {
    setTarget({ department, opener });
    setSheetOpen(true);
  };

  const handleAdded = (department: Department) => {
    setSheetOpen(false);
    setStaleNames(0);
    toast({ message: `Added ${department.name}` });
    refresh();
  };

  const handleRenamed = (renamed: RenamedDepartment) => {
    setSheetOpen(false);
    setStaleNames(renamed.staff_on_old_name);
    toast({ message: `Renamed to ${renamed.name}` });
    refresh();
  };

  const handleGone = () => {
    setSheetOpen(false);
    refresh();
  };

  // --- delete -----------------------------------------------------------------------------------------------------

  const attemptDelete = async (department: Department, force: boolean, opener: Opener): Promise<void> => {
    setBusyId(department.id);
    try {
      await deleteDepartment(department.id, { force });
      setStaleNames(0);
      toast({ message: `Deleted ${department.name}` });
      refresh();
    } catch (error) {
      if (!force && isInUse(error)) {
        // People still carry the name: say how many, and delete only when the person says so again.
        const count = staffCountOf(error) ?? department.staff_count;
        const again = await confirm({
          title: `Delete ${department.name} anyway?`,
          message: `${stillInSentence(count, department.name)} Their profiles keep the name.`,
          confirmLabel: 'Delete anyway',
          destructive: true,
          opener,
        });
        if (again) await attemptDelete(department, true, opener);
        return;
      }
      if (isApiError(error) && error.isNotFound()) {
        toast({ message: 'That department was already removed.', tone: 'info' });
        refresh();
        return;
      }
      haptic('error');
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    } finally {
      setBusyId(null);
    }
  };

  const askDelete = async (department: Department, opener: Opener): Promise<void> => {
    if (deleting.current) return;
    deleting.current = true;
    try {
      const sure = await confirm({
        title: `Delete ${department.name}?`,
        message: 'It will no longer be in the department lists of the staff forms.',
        confirmLabel: 'Delete',
        destructive: true,
        opener,
      });
      if (sure) await attemptDelete(department, false, opener);
    } finally {
      deleting.current = false;
    }
  };

  // --- what to show -----------------------------------------------------------------------------------------------

  const serverRefused = isApiError(query.error) && query.error.isForbidden();
  const forbidden = !canManage || serverRefused;
  const departments = query.data?.data;

  const leading = { icon: 'chev-l', label: 'Back', onPress: leave } as const;
  const navBar = (
    <NavBar
      testID="departments-nav"
      title="Departments"
      largeTitle
      leading={leading}
      trailing={
        forbidden ? undefined : (
          <GlassButton
            ref={addButton}
            testID="department-add"
            icon="plus"
            accessibilityLabel="Add department"
            disabled={!online}
            onPress={() => requireOnline(openAdd, { toast })}
          />
        )
      }
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (departments === undefined && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="departments-error"
          title="Couldn't load departments"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (departments === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, so say so instead of a skeleton that never ends.
    body = (
      <Group>
        <ErrorState
          testID="departments-offline-empty"
          title="Couldn't load departments"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (departments === undefined) {
    body = (
      <Group testID="departments-loading">
        <Card>
          <SkeletonRow count={6} lines={1} />
        </Card>
      </Group>
    );
  } else if (departments.length === 0) {
    body = (
      <Group>
        <EmptyState
          testID="departments-empty"
          icon="building"
          tone="fill"
          title="No departments yet"
          message="Add the first one. Staff forms pick their department from this list."
          action={online ? { label: 'Add the first department', onPress: openAdd } : undefined}
        />
      </Group>
    );
  } else {
    body = (
      <Group footer="Renaming a department does not change people's profiles.">
        <Card testID="departments-list">
          {departments.map((department) => (
            <DepartmentRow
              key={department.id}
              department={department}
              busy={busyId === department.id}
              onPress={(row, opener) => {
                setPicked({ department: row, opener });
                setPickerOpen(true);
              }}
            />
          ))}
        </Card>
      </Group>
    );
  }

  const banners =
    !forbidden && (!online || staleNames > 0) ? (
      <Group>
        <View style={{ gap: space.md }}>
          {!online ? (
            <Banner
              testID="departments-offline"
              tone="warn"
              icon="cloud-off"
              title="Offline · departments can't be changed"
              message={departments !== undefined ? 'You can still read the saved list.' : undefined}
            />
          ) : null}
          {staleNames > 0 ? (
            <Banner
              testID="departments-old-name"
              tone="warn"
              icon="info"
              title={oldNameSentence(staleNames)}
              action={{ label: 'Dismiss', onPress: () => setStaleNames(0) }}
            />
          ) : null}
        </View>
      </Group>
    ) : null;

  const actions = picked
    ? [
        {
          label: 'Rename',
          disabled: !online,
          onPress: () => requireOnline(() => openRename(picked.department, picked.opener), { toast }),
        },
        {
          label: 'Delete',
          destructive: true,
          disabled: !online,
          onPress: () => requireOnline(() => void askDelete(picked.department, picked.opener), { toast }),
        },
      ]
    : [];

  return (
    <>
      <Screen
        testID="departments-screen"
        navBar={navBar}
        onRefresh={forbidden ? undefined : () => query.refetch()}
      >
        {banners}
        {body}
      </Screen>

      {forbidden ? null : (
        <>
          <ActionSheet
            visible={pickerOpen}
            onClose={() => setPickerOpen(false)}
            title={picked?.department.name}
            message={picked ? peopleLabel(picked.department.staff_count) : undefined}
            actions={actions}
            opener={picked?.opener}
          />
          <DepartmentSheet
            visible={sheetOpen}
            department={target.department}
            opener={target.opener}
            onClose={() => setSheetOpen(false)}
            onAdded={handleAdded}
            onRenamed={handleRenamed}
            onGone={handleGone}
            onDuplicate={refresh}
          />
        </>
      )}
    </>
  );
}
