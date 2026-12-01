import React from 'react';

import { Banner } from '@/ui';

/**
 * The cue of a pushed settings screen while the phone has no connection. Pushed `/m/...` screens have no global offline
 * banner, and every control of this module is disabled while it shows (the mockup's wording).
 */
export function OfflineNote() {
  return <Banner tone="warn" icon="cloud-off" title="Offline · settings can't be changed" message="Values stay readable." testID="offline-note" />;
}
