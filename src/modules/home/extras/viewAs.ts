/**
 * "Viewing as": which layout an Admin is looking at (wave A plan D11). It is a layout preview, not impersonation: the server
 * answers the same person's own numbers in another layout. The choice lives in memory only, in this small store, and is
 * forgotten at sign-out (the wipe hook) and when the capability goes away.
 *
 * `null` means "my own layout": Home then asks without `?as=` and uses the bare `['home', 'summary']` key.
 */
import { create } from 'zustand';

import { registerWipeHook } from '@/lib/storage';

interface ViewAsState {
  /** The layout being previewed, or null for the person's own. */
  profile: string | null;
  choose: (profile: string | null) => void;
  reset: () => void;
}

export const useViewAsStore = create<ViewAsState>((set) => ({
  profile: null,
  choose: (profile) => set({ profile }),
  reset: () => set({ profile: null }),
}));

/** Back to the person's own layout. Also what every sign-out, 401 wipe and End shift does. */
export function resetViewAs(): void {
  useViewAsStore.getState().reset();
}

registerWipeHook('home.view_as', () => resetViewAs());

/** The words for the layouts the server knows: the segment, what a screen reader says, and the phrase of the preview banner. */
const NAMES: Record<string, { segment: string; spoken: string; phrase: string }> = {
  admin: { segment: 'Admin', spoken: 'Admin', phrase: 'an Admin' },
  hod: { segment: 'HOD', spoken: 'Head of Department', phrase: 'a Head of Department' },
  employee: { segment: 'Employee', spoken: 'Employee', phrase: 'an Employee' },
  security: { segment: 'Security', spoken: 'Security', phrase: 'a Security officer' },
};

function capitalised(profile: string): string {
  const words = profile.replace(/[_-]+/g, ' ').trim();
  return words === '' ? profile : words.charAt(0).toUpperCase() + words.slice(1);
}

/** "HOD": the short name on a segment. A layout the app has never heard of is shown as its own capitalised name. */
export function profileSegment(profile: string): string {
  return NAMES[profile]?.segment ?? capitalised(profile);
}

/** "Head of Department": what a screen reader says for a segment. */
export function profileSpoken(profile: string): string {
  return NAMES[profile]?.spoken ?? capitalised(profile);
}

/** "a Head of Department": the role in the sentence of the preview banner. */
export function profilePhrase(profile: string): string {
  return NAMES[profile]?.phrase ?? `a ${capitalised(profile)}`;
}

/** The sentence of the preview banner. */
export function previewSentence(profile: string): string {
  return `Preview: Home as ${profilePhrase(profile)} sees it. Numbers are yours.`;
}
