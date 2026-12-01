import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { useOutbox } from '@/lib/outbox';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  ACTION_BAR_BOTTOM,
  Button,
  Card,
  ErrorState,
  Field,
  FloatingActionBar,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  Skeleton,
  SkeletonRow,
  Text,
  confirm,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { saveSettings } from '../api';
import { FormScroll } from '../components/FormScroll';
import { FuelCostHistory } from '../components/ReportSections';
import { useGoBack, failureSentence, isForbiddenError, useTransportSettings } from '../hooks';
import { afterWriteKeys, transportKeys } from '../keys';
import { useBindTransportClient } from '../outbox';
import {
  MAX_DEPARTMENT_NAME,
  MESSAGE_DEPARTMENTS_INVALID,
  departmentProblem,
  normalizeDepartment,
  settingsBody,
  settingsFormSchema,
  settingsFormValuesOf,
  type SettingsFormValues,
  type TransportSettings,
} from '../schemas';

/** The floating bar is a 54 pt button in 8 pt of glass. */
const ACTION_BAR_HEIGHT = 70;

const OFFLINE: ErrorLike = { code: 'network' };

/** The fields a refusal of the server may name. */
const FIELDS: ReadonlySet<string> = new Set(['fuel_cost_per_liter', 'avg_fuel_usage_per_hour', 'tank_capacity', 'reserve_capacity', 'departments']);

const styles = StyleSheet.create({
  addBlock: {
    padding: 16,
    gap: 12,
  },
  formError: {
    marginTop: 8,
    marginHorizontal: 4,
  },
});

/**
 * `/m/transport/settings` (TRN-02): the fuel price per litre, the average use per hour, the tank, the reserve and the departments,
 * with the history of the price under them. Saving is online only: one request, and the answer the server gives replaces what
 * every screen reads (the gauge of the log is drawn against the tank, a new trip takes its department from the list).
 */
export function SettingsScreen() {
  const goBack = useGoBack();
  const online = useIsOnline();
  const canUse = useCan('transport.access');
  const settingsQuery = useTransportSettings(canUse);
  const data = settingsQuery.data;

  const nav = (onBack: () => void) => <NavBar testID="transport-settings-nav" title="Settings" leading={{ icon: 'chev-l', label: 'Back', onPress: onBack }} />;

  if (!canUse || (settingsQuery.isError && isForbiddenError(settingsQuery.error))) {
    return (
      <Screen testID="transport-settings" navBar={nav(goBack)}>
        <ForbiddenState testID="transport-settings-forbidden" />
      </Screen>
    );
  }

  if (data === undefined) {
    if (settingsQuery.isError)
      return (
        <Screen testID="transport-settings" navBar={nav(goBack)}>
          <ErrorState testID="transport-settings-error" title="Couldn't load the settings" error={settingsQuery.error as ErrorLike} onRetry={() => void settingsQuery.refetch()} retrying={settingsQuery.isRefetching} />
        </Screen>
      );
    if (!online || settingsQuery.fetchStatus === 'paused')
      return (
        <Screen testID="transport-settings" navBar={nav(goBack)}>
          <OfflineBanner testID="transport-settings-offline" status="offline" />
          <ErrorState testID="transport-settings-error" title="Couldn't load the settings" error={OFFLINE} onRetry={() => void settingsQuery.refetch()} />
        </Screen>
      );
    return (
      <Screen testID="transport-settings" navBar={nav(goBack)}>
        <SettingsSkeleton />
      </Screen>
    );
  }

  // The form starts from the settings as they were read once. A change that arrives later does not overwrite what is being typed.
  return <SettingsForm initial={data} />;
}

interface SettingsFormProps {
  initial: TransportSettings;
}

function SettingsForm({ initial }: SettingsFormProps) {
  const client = useBindTransportClient();
  const goBack = useGoBack();
  const online = useIsOnline();
  const outbox = useOutbox();
  const { space } = useTheme();
  const inset = useMemo(() => ({ marginHorizontal: space.gutter }), [space.gutter]);

  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsFormSchema),
    defaultValues: useMemo(() => settingsFormValuesOf(initial), [initial]),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const { control, handleSubmit, formState, setValue, setError } = form;
  const dirty = formState.isDirty;
  const departments = useWatch({ control, name: 'departments' }) ?? [];

  const [newDepartment, setNewDepartment] = useState('');
  const [newProblem, setNewProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Set before anything is awaited, so a second press while the first is still running starts nothing.
  const working = useRef(false);
  const asking = useRef(false);
  // The settings are saved: the screen is on its way out, and a press during the closing animation saves nothing.
  const [done, setDone] = useState(false);

  const say = (error: unknown): void => {
    void haptic('error');
    toast({ message: failureSentence(error), tone: 'danger' });
  };

  /** A 422 of the server goes under the fields it names; anything else is said. */
  const refuse = (error: unknown): void => {
    if (isApiError(error) && error.fields) {
      let placed = false;
      for (const [name, messages] of Object.entries(error.fields)) {
        if (FIELDS.has(name) && messages[0]) {
          setError(name as keyof SettingsFormValues, { type: 'server', message: messages[0] });
          placed = true;
        }
      }
      if (placed) {
        void haptic('error');
        return;
      }
    }
    say(error);
  };

  // -------------------------------------------------------------------------------------------------------
  // The departments
  // -------------------------------------------------------------------------------------------------------

  const addDepartment = (): void => {
    const problem = departmentProblem(newDepartment, departments);
    if (problem !== null) {
      setNewProblem(problem);
      void haptic('error');
      return;
    }
    setValue('departments', [...departments, normalizeDepartment(newDepartment)], { shouldDirty: true, shouldValidate: true });
    setNewDepartment('');
    setNewProblem(null);
  };

  const removeDepartment = (name: string): void => {
    setValue(
      'departments',
      departments.filter((item) => item !== name),
      { shouldDirty: true, shouldValidate: true },
    );
  };

  // -------------------------------------------------------------------------------------------------------
  // Saving and leaving
  // -------------------------------------------------------------------------------------------------------

  /** Checks what was typed, then saves online and puts the answer where every screen reads it. */
  const save = handleSubmit(async (values) => {
    if (!requireOnline(() => undefined, { toast })) return;
    try {
      const answer = await saveSettings(settingsBody(values));
      // The answer is what every screen reads from now on; the log and the report are read again for what follows from it.
      client.setQueryData(transportKeys.settings(), { data: answer.data, meta: answer.meta });
      void invalidateForNotice(client, afterWriteKeys());
      void haptic('success');
      toast({ message: 'Settings saved', tone: 'success' });
      setDone(true);
      goBack();
    } catch (error) {
      refuse(error);
    }
  });

  /** One press of Save: a second press while the first is still running, or once the settings are saved, starts nothing. */
  const pressSave = (): void => {
    if (working.current || done) return;
    working.current = true;
    setBusy(true);
    void save().finally(() => {
      working.current = false;
      setBusy(false);
    });
  };

  /** Closes at once for a clean form, or after the person agrees to throw their changes away. */
  const requestClose = useCallback(async () => {
    if (working.current) return;
    if (!dirty) {
      goBack();
      return;
    }
    if (asking.current) return;
    asking.current = true;
    try {
      const leave = await confirm({ title: 'Discard your changes?', message: 'Nothing was saved. The settings stay as they were.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true });
      if (leave) goBack();
    } finally {
      asking.current = false;
    }
  }, [dirty, goBack]);

  // The Android back button asks the same question when there is something to lose.
  useEffect(() => {
    if (!dirty && !busy) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) void requestClose();
      return true;
    });
    return () => subscription.remove();
  }, [dirty, busy, requestClose]);

  const errorOf = (name: keyof SettingsFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  // -------------------------------------------------------------------------------------------------------
  // The screen
  // -------------------------------------------------------------------------------------------------------

  const cannotSave = !dirty || !online;
  const footnote = !online ? 'Changes to the settings need a connection.' : undefined;

  return (
    <Screen
      testID="transport-settings"
      navBar={<NavBar testID="transport-settings-nav" title="Settings" leading={{ icon: 'chev-l', label: 'Back', onPress: () => void requestClose() }} />}
      // The form scrolls by itself, so the action bar and the footnote below it float over the bottom of the screen.
      scroll="list"
      bottomInset={ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT + space.lg}
    >
      <FormScroll testID="transport-settings-scroll" paddingTop={space.sm}>
        {!online ? <OfflineBanner testID="transport-settings-offline" status="offline" pendingCount={outbox.pending} /> : null}
        <View style={[inset, { marginBottom: space.md }]}>
          <Text role="callout" tone="muted" testID="transport-settings-note">
            Changes apply to the portal and to CoraFlow, for everyone.
          </Text>
        </View>

        <Group>
          <Section title="Fuel" variant="small">
            <Card padded>
              <Controller
                control={control}
                name="fuel_cost_per_liter"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="transport-settings-price"
                    label="Fuel cost per litre (USD)"
                    prefix="$"
                    hint="Trips logged after a change use the new price."
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('fuel_cost_per_liter')}
                    keyboardType="decimal-pad"
                    autoComplete="off"
                    textContentType="none"
                    returnKeyType="next"
                  />
                )}
              />
              <Controller
                control={control}
                name="avg_fuel_usage_per_hour"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="transport-settings-usage"
                    label="Average fuel use per hour (L)"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('avg_fuel_usage_per_hour')}
                    keyboardType="decimal-pad"
                    autoComplete="off"
                    textContentType="none"
                    returnKeyType="done"
                  />
                )}
              />
            </Card>
          </Section>
        </Group>

        <Group footer="The fuel gauge is drawn against the tank and its reserve together, and warns when the fuel is under the reserve.">
          <Section title="Tank" variant="small">
            <Card padded>
              <Controller
                control={control}
                name="tank_capacity"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="transport-settings-tank"
                    label="Tank capacity (L)"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('tank_capacity')}
                    keyboardType="decimal-pad"
                    autoComplete="off"
                    textContentType="none"
                    returnKeyType="next"
                  />
                )}
              />
              <Controller
                control={control}
                name="reserve_capacity"
                render={({ field }) => (
                  <Field
                    ref={field.ref}
                    testID="transport-settings-reserve"
                    label="Reserve capacity (L)"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errorOf('reserve_capacity')}
                    keyboardType="decimal-pad"
                    autoComplete="off"
                    textContentType="none"
                    returnKeyType="done"
                  />
                )}
              />
            </Card>
          </Section>
        </Group>

        <Group footer="A new trip offers these as its departments. Names are kept in capitals, as the portal keeps them.">
          <Section title="Departments" variant="small" aside={departments.length === 1 ? '1 department' : `${departments.length} departments`}>
            <Card testID="transport-settings-departments">
              {departments.map((name) => (
                <Row
                  key={name}
                  testID={`transport-settings-department-${name}`}
                  title={name}
                  accessibilityLabel={`Department ${name}`}
                  trailing={
                    <Button
                      testID={`transport-settings-remove-${name}`}
                      label="Remove"
                      icon="x"
                      size="sm"
                      variant="secondary"
                      accessibilityLabel={`Remove ${name}`}
                      onPress={() => removeDepartment(name)}
                    />
                  }
                />
              ))}
              <View testID="transport-settings-add-department" style={styles.addBlock}>
                <Field
                  testID="transport-settings-new-department"
                  label="Add a department"
                  placeholder="For example, Front Office"
                  autoCapitalize="characters"
                  maxLength={MAX_DEPARTMENT_NAME + 20}
                  autoComplete="off"
                  textContentType="none"
                  returnKeyType="done"
                  value={newDepartment}
                  onChange={(text) => {
                    setNewDepartment(text);
                    if (newProblem !== null) setNewProblem(null);
                  }}
                  onSubmitEditing={addDepartment}
                  error={newProblem ?? undefined}
                />
                <Button testID="transport-settings-add" label="Add" icon="plus" size="sm" variant="secondary" onPress={addDepartment} />
              </View>
            </Card>
            {errorOf('departments') ? (
              <Text role="subhead" tone="danger" accessibilityRole="alert" testID="transport-settings-departments-error" style={styles.formError}>
                {errorOf('departments') ?? MESSAGE_DEPARTMENTS_INVALID}
              </Text>
            ) : null}
          </Section>
        </Group>

        <FuelCostHistory history={initial.fuel_cost_history} testID="transport-settings" />
      </FormScroll>

      <FloatingActionBar
        testID="transport-settings-bar"
        secondary={{ label: 'Cancel', onPress: () => void requestClose(), disabled: busy }}
        primary={{ label: 'Save', icon: 'check', onPress: pressSave, loading: busy, loadingLabel: 'Saving', disabled: cannotSave || done }}
      />
      {footnote ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT, paddingHorizontal: space.gutter }}>
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            {footnote}
          </Text>
        </View>
      ) : null}
    </Screen>
  );
}

/** The settings while they load: four fields, the rows of the departments and the chart, each where the real one will be. */
function SettingsSkeleton() {
  const { space } = useTheme();
  return (
    <View testID="transport-settings-skeleton" accessible accessibilityLabel="Loading the settings" style={{ marginHorizontal: space.gutter }}>
      <Skeleton height={40} width={260} />
      <Skeleton height={200} radius={18} style={{ marginTop: space.xxl }} />
      <Skeleton height={130} radius={18} style={{ marginTop: space.xxl }} />
      <SkeletonRow testID="transport-settings-skeleton-rows" count={4} leading="none" lines={1} card style={{ marginTop: space.xxl }} />
    </View>
  );
}
