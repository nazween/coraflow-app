/**
 * Create or edit an asset (task C-APP-AUD-06). Delete marks it retired, which is what the website does.
 * Online only. An empty place and an empty due date are sent as null.
 */
import React, { useEffect, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { DateField } from '@/features/opskit';
import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { Button, ChipGroup, ErrorState, Field, Row, Sheet, SkeletonRow, Text, TextArea, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { fetchLocations } from '../../core/data';
import { auditKeys } from '../../keys';
import type { AuditLocation } from '../../schemas';
import { saveAsset } from '../api';
import { assetCategoryLabel } from '../format';
import { ASSET_DELETE, finishWrite, useKeptKey, useOnlineWrite, useRecordDelete } from '../hooks';
import { ASSET_CATEGORIES, ASSET_FIELDS, ASSET_STATUSES, assetFormSchema, assetPayload, type Asset, type AssetCategory, type AssetFormValues, type AssetStatus } from '../schemas';
import { ChoiceList, DeleteButton, FieldError, FormBody, SaveButton } from './parts';

export interface AssetFormSheetProps {
  visible: boolean;
  asset: Asset | null;
  canWrite: boolean;
  onClose: () => void;
  opener?: SheetProps['opener'];
  testID?: string;
}

const CATEGORY_OPTIONS = ASSET_CATEGORIES.map((value) => ({ value, label: assetCategoryLabel(value) }));
const STATUS_OPTIONS: { value: AssetStatus; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'maintenance', label: 'In Maintenance' },
  { value: 'retired', label: 'Retired' },
];

function isCategory(value: string): value is AssetCategory {
  return (ASSET_CATEGORIES as readonly string[]).includes(value);
}

function isStatus(value: string): value is AssetStatus {
  return (ASSET_STATUSES as readonly string[]).includes(value);
}

function dayOf(value: string | null): string {
  if (!value) return '';
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';
}

function starting(asset: Asset | null): AssetFormValues {
  if (!asset) {
    return { name: '', category: 'equipment', location_id: null, serial_number: '', status: 'active', next_inspection_due: '', notes: '' };
  }
  return {
    name: asset.name,
    category: asset.category,
    location_id: asset.location_id,
    serial_number: asset.serial_number ?? '',
    status: asset.status,
    next_inspection_due: dayOf(asset.next_inspection_due),
    notes: asset.notes ?? '',
  };
}

export function AssetFormSheet({ visible, asset, canWrite, onClose, opener, testID = 'audit-asset-form' }: AssetFormSheetProps) {
  const client = useQueryClient();
  const onlineWrite = useOnlineWrite();
  const kept = useKeptKey();
  const remove = useRecordDelete(ASSET_DELETE);
  const deleteRef = useRef<View>(null);
  const [step, setStep] = useState<'form' | 'location'>('form');
  const [locationName, setLocationName] = useState<string | null>(asset?.location_name ?? null);

  const locations = useApiQuery<AuditLocation[], AuditMeta, AuditLocation[]>(auditKeys.locations(), ({ signal }) => fetchLocations(signal), {
    select: (page) => page.data,
    enabled: visible && step === 'location',
  });

  const form = useForm<AssetFormValues>({ resolver: zodResolver(assetFormSchema), defaultValues: starting(asset) });
  const latest = useRef(asset);
  const recordId = asset?.id ?? 0;

  useEffect(() => {
    latest.current = asset;
  }, [asset]);

  useEffect(() => {
    if (!visible) return;
    form.reset(starting(latest.current));
    setLocationName(latest.current?.location_name ?? null);
    setStep('form');
  }, [visible, recordId, form]);

  const locationId = useWatch({ control: form.control, name: 'location_id' });
  const categoryError = form.formState.errors.category?.message;
  const statusError = form.formState.errors.status?.message;
  const locationError = form.formState.errors.location_id?.message;

  const { submit, busy } = useSubmit<[AssetFormValues], number | null, AssetFormValues>(
    async (values) => {
      const id = latest.current?.id;
      const payload = assetPayload(values, id);
      return finishWrite(onlineWrite, kept, client, 'asset', payload, (key) => saveAsset(values, id, key), 'Asset saved');
    },
    { form, fieldOptions: { only: ASSET_FIELDS } },
  );

  const onSave = form.handleSubmit(async (values) => {
    const saved = await submit(values);
    if (saved === null || saved === undefined) return;
    onClose();
  });

  const onDelete = async () => {
    if (asset === null) return;
    const deleted = await remove(asset.id, deleteRef);
    if (deleted) onClose();
  };

  let body: React.ReactNode;
  if (step === 'location') {
    body = (
      <FormBody testID={`${testID}-locations-step`}>
        <Button variant="secondary" label="Back" icon="chev-l" onPress={() => setStep('form')} testID={`${testID}-back`} />
        {locations.isError && locations.data === undefined ? (
          <ErrorState testID={`${testID}-locations-error`} title="Couldn't load the places" error={locations.error as ErrorLike} onRetry={() => void locations.refetch()} retrying={locations.isRefetching} />
        ) : locations.data === undefined ? (
          <SkeletonRow testID={`${testID}-locations-loading`} count={4} card />
        ) : (
          <ChoiceList
            choices={[{ id: null, label: 'No location' }, ...locations.data.map((item) => ({ id: item.id, label: item.name }))]}
            chosen={locationId}
            onChoose={(choice) => {
              form.setValue('location_id', choice.id, { shouldDirty: true, shouldValidate: true });
              setLocationName(choice.id === null ? null : choice.label);
              setStep('form');
            }}
            searchPlaceholder="Search places"
            accessibilityLabel="Location"
            testID={`${testID}-locations`}
          />
        )}
      </FormBody>
    );
  } else {
    body = (
      <FormBody testID={`${testID}-body`}>
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <Field ref={field.ref} testID={`${testID}-name`} label="Name" placeholder="Pool ladder" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />
          )}
        />
        <Text role="caption" tone="muted">
          Category
        </Text>
        <Controller
          control={form.control}
          name="category"
          render={({ field }) => (
            <ChipGroup
              testID={`${testID}-category`}
              accessibilityLabel="Category"
              options={CATEGORY_OPTIONS}
              value={field.value}
              disabled={!canWrite}
              onChange={(value) => {
                if (isCategory(value)) field.onChange(value);
              }}
            />
          )}
        />
        <FieldError message={categoryError} testID={`${testID}-category-error`} />
        <Text role="caption" tone="muted">
          Status
        </Text>
        <Controller
          control={form.control}
          name="status"
          render={({ field }) => (
            <ChipGroup
              testID={`${testID}-status`}
              accessibilityLabel="Status"
              options={STATUS_OPTIONS}
              value={field.value}
              disabled={!canWrite}
              onChange={(value) => {
                if (isStatus(value)) field.onChange(value);
              }}
            />
          )}
        />
        <FieldError message={statusError} testID={`${testID}-status-error`} />
        <Row
          testID={`${testID}-location`}
          icon="pin"
          title="Location"
          value={locationName ?? 'No location'}
          accessibilityLabel={`Location, ${locationName ?? 'No location'}`}
          accessibilityHint={canWrite ? 'Choose a place' : undefined}
          onPress={canWrite ? () => setStep('location') : undefined}
        />
        <FieldError message={locationError} testID={`${testID}-location-error`} />
        <Controller
          control={form.control}
          name="serial_number"
          render={({ field, fieldState }) => (
            <Field ref={field.ref} testID={`${testID}-serial`} label="Serial number" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabled={!canWrite} />
          )}
        />
        <Controller
          control={form.control}
          name="next_inspection_due"
          render={({ field, fieldState }) => (
            <DateField ref={field.ref} testID={`${testID}-due`} label="Next inspection due" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} clearable disabled={!canWrite} />
          )}
        />
        <Controller
          control={form.control}
          name="notes"
          render={({ field, fieldState }) => (
            <TextArea ref={field.ref} testID={`${testID}-notes`} label="Notes" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minHeight={80} disabled={!canWrite} />
          )}
        />
        {canWrite ? <SaveButton label="Save" working={busy} onPress={() => void onSave()} testID={`${testID}-save`} /> : null}
        {canWrite && asset !== null ? (
          <View ref={deleteRef} collapsable={false}>
            <DeleteButton label="Delete asset" testID={`${testID}-delete`} onPress={() => void onDelete()} />
          </View>
        ) : null}
        {!canWrite ? (
          <Text role="caption" tone="muted">
            You can look at this. You need permission to change it.
          </Text>
        ) : null}
      </FormBody>
    );
  }

  const title = step === 'location' ? 'Choose a location' : asset ? (canWrite ? 'Edit asset' : 'Asset') : 'New asset';
  return (
    <Sheet visible={visible} onClose={onClose} title={title} detents={['large']} opener={opener}>
      {body}
    </Sheet>
  );
}
