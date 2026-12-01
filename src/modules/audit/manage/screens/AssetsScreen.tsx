/**
 * Assets (`/m/audit/assets`). Search and category go to `get_assets`.
 * Creating and editing need `audit.assets`. Delete retires the asset. Anyone with `audit.access` can look.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { View } from 'react-native';

import { useApiQuery } from '@/lib/query';
import { ChipGroup, ForbiddenState, GlassButton, Group, NavBar, Screen, SearchField, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { StateFrame } from '../../core/components/StateFrame';
import { useGoBack } from '../../core/hooks';
import { AUDIT_HOME } from '../../core/routes';
import { auditKeys } from '../../keys';
import { fetchAssets, type AssetFilters } from '../api';
import { AssetFormSheet } from '../components/AssetFormSheet';
import { Loaded, OfflineNote, RecordRow } from '../components/parts';
import { OVERDUE_PILL, assetCategoryLabel, assetDetail, assetOverdue, assetStatusPill } from '../format';
import { useManageAccess } from '../hooks';
import { ASSET_CATEGORIES, type Asset, type AssetCategory } from '../schemas';

type CategoryFilter = 'all' | AssetCategory;

const CATEGORIES: { value: CategoryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  ...ASSET_CATEGORIES.map((value) => ({ value, label: assetCategoryLabel(value) })),
];

export function AssetsScreen() {
  const access = useManageAccess();
  const goBack = useGoBack(AUDIT_HOME);
  const newRef = useRef<View>(null);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [sheet, setSheet] = useState<{ visible: boolean; asset: Asset | null; opener?: SheetProps['opener'] }>({ visible: false, asset: null });

  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const filters = useMemo<AssetFilters>(() => {
    const next: AssetFilters = {};
    if (search !== '') next.search = search;
    if (category !== 'all') next.category = category;
    return next;
  }, [search, category]);

  const query = useApiQuery<Asset[], AuditMeta, Asset[]>(auditKeys.assets(filters), ({ signal }) => fetchAssets(filters, signal), {
    select: (page) => page.data,
    placeholderData: keepPreviousData,
    enabled: access.access,
  });

  if (!access.access) {
    return (
      <StateFrame title="Assets" onBack={goBack} testID="audit-assets-forbidden-screen">
        <ForbiddenState testID="audit-assets-forbidden" />
      </StateFrame>
    );
  }

  const filtering = search !== '' || category !== 'all';
  const rows = query.data;

  return (
    <>
      <Screen
        testID="audit-assets"
        onRefresh={() => query.refetch()}
        refreshing={Boolean(query.data) && query.isRefetching && !query.isPlaceholderData}
        navBar={
          <NavBar
            testID="audit-assets-nav"
            title="Assets"
            largeTitle
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={access.assets ? <GlassButton ref={newRef} icon="plus" accessibilityLabel="Add asset" testID="audit-assets-new" onPress={() => setSheet({ visible: true, asset: null, opener: newRef })} /> : undefined}
          />
        }
      >
        <Group testID="audit-assets-body">
          <OfflineNote />
          <SearchField testID="audit-assets-search" value={text} onChange={setText} placeholder="Search assets" accessibilityLabel="Search assets" autoCapitalize="none" autoCorrect={false} />
          <ChipGroup testID="audit-assets-category" accessibilityLabel="Category" options={CATEGORIES} value={category} onChange={(value) => setCategory(value as CategoryFilter)} />
          <Loaded
            rows={rows}
            isError={query.isError && !query.isPlaceholderData}
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isRefetching}
            emptyTitle={filtering ? 'No assets match' : 'No assets yet'}
            emptyMessage={filtering ? 'Try a different name or category.' : access.assets ? 'Tap Add asset at the top to add one.' : 'Assets that are recorded appear here.'}
            errorTitle="Couldn't load the assets"
            testID="audit-assets-list"
          >
            {rows?.map((row) => (
              <RecordRow
                key={row.id}
                testID={`audit-asset-${row.id}`}
                icon="gear"
                title={row.name}
                subtitle={assetDetail(row)}
                pills={[assetStatusPill(row.status), ...(assetOverdue(row.next_inspection_due) ? [OVERDUE_PILL] : [])]}
                hint="Opens the asset"
                onPress={(opener) => setSheet({ visible: true, asset: row, opener })}
              />
            ))}
          </Loaded>
        </Group>
      </Screen>
      <AssetFormSheet visible={sheet.visible} asset={sheet.asset} canWrite={access.assets} opener={sheet.opener} onClose={() => setSheet({ visible: false, asset: null })} />
    </>
  );
}
