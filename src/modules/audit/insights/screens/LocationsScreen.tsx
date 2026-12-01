/**
 * Locations. Anyone with audit access can read them. Add, rename and delete need `audit.settings`, and each write
 * is online only. `parent_id` is always sent so a rename does not detach a child place.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { Button, Card, EmptyState, Field, ForbiddenState, GlassButton, Group, Row, Sheet, confirm, toast, type SheetProps } from '@/ui';

import { useGoBack } from '../../core/hooks';
import { auditKeys } from '../../keys';
import type { AuditLocation } from '../../schemas';
import { deleteLocation, fetchLocations, saveLocation } from '../api';
import { InsightFrame, LoadBlock } from '../components/Parts';
import { OFFLINE, useInsightAccess, useKeptKey, useOnlineWrite, useRefreshSettings } from '../hooks';
import { SETTINGS_ROUTE } from '../routes';
import { locationPayload, type LocationDraft } from '../schemas';

const locationSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.'),
  sort_order: z.string(),
});

type LocationValues = z.infer<typeof locationSchema>;

const FIELDS = ['name', 'sort_order'] as const;

function valuesOf(location: AuditLocation | null): LocationValues {
  return { name: location?.name ?? '', sort_order: location ? String(location.sort_order ?? 0) : '0' };
}

type Opener = SheetProps['opener'];

/** One place. It keeps its own ref, so that screen reader focus can return to it when its sheet closes. */
function LocationRow({ location, canWrite, onOpen }: { location: AuditLocation; canWrite: boolean; onOpen: (location: AuditLocation, opener: Opener) => void }) {
  const ref = useRef<View>(null);
  return (
    <Row
      ref={ref}
      testID={`audit-location-${location.id}`}
      icon="pin"
      title={location.name}
      subtitle={location.type ? `Sort ${location.sort_order ?? 0} · ${location.type}` : `Sort ${location.sort_order ?? 0}`}
      chevron={canWrite}
      onPress={canWrite ? () => onOpen(location, ref) : undefined}
      accessibilityLabel={location.name}
    />
  );
}

function LocationsBody({ canWrite }: { canWrite: boolean }) {
  const goBack = useGoBack(SETTINGS_ROUTE);
  const refresh = useRefreshSettings();
  const onlineWrite = useOnlineWrite();
  const { keyFor, forget } = useKeptKey();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AuditLocation | null>(null);
  const [opener, setOpener] = useState<Opener>(null);
  const addButton = useRef<View>(null);
  const deleteButton = useRef<View>(null);
  const locations = useApiQuery(auditKeys.locations(), ({ signal }) => fetchLocations(signal));
  const form = useForm<LocationValues>({ resolver: zodResolver(locationSchema), defaultValues: valuesOf(null) });

  useEffect(() => {
    if (!open) return;
    form.reset(valuesOf(editing));
  }, [open, editing, form]);

  const { submit, busy } = useSubmit<[LocationValues], number | null, LocationValues>(
    async (values) => {
      const draft: LocationDraft = {
        id: editing?.id,
        name: values.name,
        sortOrder: values.sort_order,
        parentId: editing?.parent_id ?? null,
        type: editing?.type ?? null,
      };
      const payload = locationPayload(draft);
      const id = await onlineWrite(() => saveLocation(draft, keyFor(payload)));
      if (id === OFFLINE) return null;
      forget(payload);
      await refresh();
      toast({ message: editing ? 'Location saved' : 'Location added', tone: 'success' });
      return id;
    },
    { form, fieldOptions: { only: FIELDS } },
  );

  const { submit: remove, busy: removing } = useSubmit<[number], boolean>(async (id) => {
    const payload = { id };
    const result = await onlineWrite(() => deleteLocation(id, keyFor(payload)));
    if (result === OFFLINE) return false;
    forget(payload);
    await refresh();
    toast({ message: 'Location deleted', tone: 'success' });
    return true;
  });

  const save = form.handleSubmit(async (values) => {
    const id = await submit(values);
    if (id === null || id === undefined) return;
    setOpen(false);
  });

  const begin = (location: AuditLocation | null, from: Opener) => {
    setEditing(location);
    setOpener(from);
    setOpen(true);
  };

  const destroy = async () => {
    if (!editing) return;
    const yes = await confirm({
      title: 'Delete this location?',
      message: 'It will no longer be offered when someone starts an inspection.',
      confirmLabel: 'Delete',
      destructive: true,
      opener: deleteButton,
    });
    if (!yes) return;
    const done = await remove(editing.id);
    if (done) setOpen(false);
  };

  return (
    <InsightFrame
      title="Locations"
      testID="audit-locations"
      onBack={goBack}
      trailing={canWrite ? <GlassButton ref={addButton} testID="audit-location-add" icon="plus" accessibilityLabel="Add location" onPress={() => begin(null, addButton)} /> : undefined}
      onRefresh={() => locations.refetch()}
      refreshing={locations.isRefetching}
    >
      <LoadBlock query={locations} title="Couldn't load locations" testID="audit-locations-list">
        {(rows) => (
          <Group testID="audit-locations-rows" footer={canWrite ? undefined : 'A manager can add and rename places.'}>
            {rows.length === 0 ? (
              <EmptyState
                testID="audit-locations-empty"
                icon="pin"
                title="No locations yet"
                message={canWrite ? 'Add a place an inspection can be about.' : undefined}
                action={canWrite ? { label: 'Add location', onPress: () => begin(null, addButton) } : undefined}
              />
            ) : (
              <Card>
                {rows.map((location) => (
                  <LocationRow key={location.id} location={location} canWrite={canWrite} onOpen={begin} />
                ))}
              </Card>
            )}
          </Group>
        )}
      </LoadBlock>
      <Sheet visible={open} onClose={() => setOpen(false)} title={editing ? 'Rename location' : 'Add location'} opener={opener}>
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <Field testID="audit-location-name" label="Name" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />
          )}
        />
        <Controller
          control={form.control}
          name="sort_order"
          render={({ field, fieldState }) => (
            <Field testID="audit-location-sort" label="Sort order" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} keyboardType="number-pad" />
          )}
        />
        <Button testID="audit-location-save" label={editing ? 'Save location' : 'Add location'} block loading={busy} onPress={() => void save()} />
        {editing && canWrite ? (
          <Button ref={deleteButton} testID="audit-location-delete" label="Delete location" variant="danger" block loading={removing} onPress={() => void destroy()} style={{ marginTop: 8 }} />
        ) : null}
      </Sheet>
    </InsightFrame>
  );
}

export function LocationsScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(SETTINGS_ROUTE);
  if (!access.access) {
    return (
      <InsightFrame title="Locations" onBack={goBack} testID="audit-locations">
        <Group>
          <ForbiddenState testID="audit-locations-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return <LocationsBody canWrite={access.settings} />;
}
