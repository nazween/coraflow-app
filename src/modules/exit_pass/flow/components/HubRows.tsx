import React from 'react';

import { Card, Row } from '@/ui';

import type { HubRowsProps } from '../../slots';
import { useOpen } from '../../hooks';
import { GATE_ROUTE, PENDING_ROUTE, useFlowCounts } from '../hooks';

/** "3 waiting for you", "1 waiting for you", or the plain subtitle when nothing waits. */
function waitingLine(count: number): string {
  return count > 0 ? `${count} waiting for you` : 'Nothing waits for you';
}

function readyLine(count: number): string {
  return count > 0 ? `${count} ready to go today` : 'Scan a pass at the jetty';
}

/**
 * The entry rows part 2 adds to the hub (the slot part 1 draws): "Approvals" with the number of passes that wait for the person, and
 * "Gate" with the number that are ready to go today. Each row shows only for the capability it needs; with neither, nothing is
 * drawn. A row without its number is still a row: the count is read from `GET /exit-passes/counts` and a phone with no connection
 * simply has none.
 */
export function HubRows({ canApprove, canGate }: HubRowsProps) {
  const open = useOpen();
  const counts = useFlowCounts(canApprove || canGate);
  if (!canApprove && !canGate) return null;

  const pending = counts.data?.approvals_pending ?? 0;
  const ready = counts.data?.gate_ready ?? 0;
  return (
    <Card>
      {canApprove ? (
        <Row
          key="approvals"
          testID="exit-pass-approvals-row"
          icon="check-circle"
          iconTone="sand"
          title="Approvals"
          subtitle={waitingLine(pending)}
          value={pending > 0 ? String(pending) : undefined}
          accessibilityLabel={`Approvals, ${waitingLine(pending)}`}
          onPress={() => open(PENDING_ROUTE)}
        />
      ) : null}
      {canGate ? (
        <Row
          key="gate"
          testID="exit-pass-gate-row"
          icon="shield"
          iconTone="sky"
          title="Gate"
          subtitle={readyLine(ready)}
          value={ready > 0 ? String(ready) : undefined}
          accessibilityLabel={`Gate, ${readyLine(ready)}`}
          onPress={() => open(GATE_ROUTE)}
        />
      ) : null}
    </Card>
  );
}
