import React, { useRef, useState } from 'react';
import type { View } from 'react-native';

import { Button, Group, Section, useTheme } from '@/ui';

import { updateSettings } from '../api';
import { tiebreakLabel } from '../format';
import { moveItem, sameOrder } from '../order';
import type { AdminView } from './AdminFrame';
import { ReorderList } from './ReorderList';
import type { OverrideJob } from './useOverrideFlow';

export interface TieBreakSectionProps {
  view: AdminView;
  /** Starts a write that may ask for an override reason. */
  write: (job: OverrideJob) => void;
  /** Another write is out: nothing here can be pressed. */
  busy: boolean;
}

/**
 * The order of the four tie-breakers (NL-09): up and down buttons, then "Save tie-breakers". The list follows the league's
 * saved order until the person moves something; a saved order is only sent when it differs. Once the knockout has begun the
 * server wants a reason (`override_required`), which the reason sheet asks for.
 */
export function TieBreakSection({ view, write, busy }: TieBreakSectionProps) {
  const { state, online } = view;
  const { space } = useTheme();
  const saved = state.tournament.tiebreak_order;
  const [draft, setDraft] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  // Screen reader focus comes back to the button when the reason sheet closes.
  const button = useRef<View>(null);
  const list = draft ?? saved;
  const dirty = draft !== null && !sameOrder(draft, saved);

  const items = list.map((key) => ({ key, label: tiebreakLabel(key) }));

  const save = () =>
    write({
      send: async (reason) => {
        setSaving(true);
        try {
          return await updateSettings(list, reason);
        } finally {
          setSaving(false);
        }
      },
      fallback: 'Tie-breakers saved',
      overrideLabel: 'Override and save',
      opener: button,
      onDone: () => setDraft(null),
    });

  return (
    <Group footer="Points always come first. Head-to-head applies only when exactly two teams are level.">
      <Section title="Tie-breakers" variant="small">
        <ReorderList
          testID="league-tiebreaks"
          items={items}
          disabled={!online || busy}
          onMove={(index, direction) => setDraft(moveItem(list, index, direction))}
        />
        <Button
          ref={button}
          testID="league-tiebreaks-save"
          label="Save tie-breakers"
          loading={saving}
          loadingLabel="Saving…"
          disabled={!dirty || !online || busy}
          block
          onPress={save}
          style={{ marginTop: space.md }}
        />
      </Section>
    </Group>
  );
}
