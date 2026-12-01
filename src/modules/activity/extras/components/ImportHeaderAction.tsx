import React from 'react';

import { useCan } from '@/lib/modules';
import { GlassButton } from '@/ui';

import { useGo } from '../../hooks';
import { IMPORT_ROUTE } from '../routes';

/**
 * The "Import" button for the bar of the Activities screen, next to "Add": it opens `/m/activity/import`. It draws nothing for a
 * person without `activity.manage`, so the screen can place it without a check of its own.
 */
export function ImportHeaderAction() {
  const canManage = useCan('activity.manage');
  const go = useGo();
  if (!canManage) return null;
  return (
    <GlassButton
      testID="activity-import-open"
      label="Import"
      accessibilityHint="Adds activities from a CSV or Excel file"
      onPress={() => go(IMPORT_ROUTE)}
    />
  );
}
