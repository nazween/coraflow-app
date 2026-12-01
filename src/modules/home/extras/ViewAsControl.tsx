import React from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import type { ApiMeta } from '@/lib/api';
import type { ApiPage } from '@/lib/query';
import { Banner, Group, Segmented, Text, useTheme, type SegmentOption } from '@/ui';

import { homeSummaryKey } from '../keys';
import type { HomeData } from '../types';
import type { UseViewAs } from './useViewAs';
import { previewSentence, profileSegment, profileSpoken } from './viewAs';

/** Two to five segments fit the control; the server names four. */
const MAX_SEGMENTS = 5;

export const VIEW_AS_LABEL = 'Viewing as';

export interface PreviewBannerProps {
  /** The layout being previewed, as the server names it ("hod"). */
  profile: string;
}

/** "Preview: Home as a Head of Department sees it. Numbers are yours." The numbers are the signed-in person's own in every layout. */
export function PreviewBanner({ profile }: PreviewBannerProps) {
  return <Banner testID="home-preview-banner" tone="warn" icon="eye" title={previewSentence(profile)} />;
}

export interface ViewAsControlProps {
  /** The Home answer on screen. The control follows its `profile_options` and `previewing`. */
  home: HomeData | undefined;
  view: UseViewAs;
}

/**
 * "Viewing as": an Admin looks at Home the way another role sees it. It is a layout preview, not impersonation: the server
 * answers the same person's own numbers in another layout, so the banner says so while a preview is on.
 *
 * Under the greeting: a `Segmented` control of the layouts the server offers (Admin, HOD, Employee, Security), then the banner
 * while previewing. Nothing renders without the capability `home.view_as` or when the server offers fewer than two layouts. The
 * person's own layout is the one the server named when it was not previewing; picking it ends the preview.
 */
export function ViewAsControl({ home, view }: ViewAsControlProps) {
  const { space } = useTheme();
  const client = useQueryClient();

  const options = home?.profile_options ?? [];
  if (!view.allowed || !home || options.length < 2) return null;

  // The person's own layout: the one the server answered before any preview. While previewing it is the bare entry's.
  const own = home.previewing ? (client.getQueryData<ApiPage<HomeData, ApiMeta>>(homeSummaryKey())?.data.profile ?? options[0]) : home.profile;
  const segments: SegmentOption[] = options.slice(0, MAX_SEGMENTS).map((profile) => ({
    value: profile,
    label: profileSegment(profile),
    accessibilityLabel: profileSpoken(profile),
  }));
  const selected = view.loading ?? home.profile;

  return (
    <Group testID="home-view-as" style={{ marginBottom: space.lg }}>
      <View style={{ gap: space.sm }}>
        <Text role="caption" tone="muted" style={{ marginHorizontal: space.xs }}>
          {VIEW_AS_LABEL}
        </Text>
        <Segmented
          testID="home-view-as-segmented"
          accessibilityLabel={VIEW_AS_LABEL}
          options={segments}
          value={selected}
          disabled={view.loading !== null}
          onChange={(profile) => void view.choose(profile, own)}
        />
        {home.previewing ? <PreviewBanner profile={home.profile} /> : null}
      </View>
    </Group>
  );
}
