import React, { useRef, useState } from 'react';
import type { View } from 'react-native';

import { ApproveBar, RejectSheet, SETTLE_MS } from '@/features/workflow';

import type { DetailFooterProps } from '../../slots';
import { useIsDecided } from '../decisions';
import { useDecide } from '../hooks';
import { useBindFlowClient } from '../outbox';

/** The chips of the reject sheet, in the mockup's order. */
export const REJECT_REASONS = ['Short-staffed', 'Clashes with roster', 'Need more detail', 'Other'] as const;

/**
 * The detail's floating footer for an approver: Reject and Approve (the workflow kit's `ApproveBar`). Approve plays the morph and
 * the success haptic, saves the decision with 5 seconds of Undo, and closes the detail once the check is drawn; the row folds out
 * of the Pending list and the toast "Approved" offers Undo. Reject opens the sheet, which needs a reason, and then does the same.
 * Only what the pass says the person may do is enabled (`can.approve`, `can.reject`); the server enforces it anyway.
 *
 * A pass that is already decided (its 5 seconds are not over) shows no bar: it would let the person decide it twice.
 */
export function ApproverFooter({ pass, close }: DetailFooterProps) {
  useBindFlowClient();
  const decide = useDecide();
  const decided = useIsDecided(pass.id);
  const rejectButton = useRef<View>(null);
  const [rejecting, setRejecting] = useState(false);
  // The bar stays mounted for the length of its own check animation: `decided` turns true at the tap, and the screen closes at the end.
  const [pressed, setPressed] = useState(false);
  // An Undo while the screen is still open brings the bar back to its first state. (State adjusted while rendering, React's way to
  // react to a change of a value.)
  const [round, setRound] = useState(0);
  const [wasDecided, setWasDecided] = useState(decided);
  if (decided !== wasDecided) {
    setWasDecided(decided);
    if (!decided && pressed) {
      setPressed(false);
      setRound((count) => count + 1);
    }
  }

  if (decided && !pressed) return null;

  const approve = () => {
    setPressed(true);
    void decide(pass, 'approve', { toastDelayMs: SETTLE_MS });
  };

  return (
    <>
      <ApproveBar
        testID="exit-pass-approve-bar"
        rejectRef={rejectButton}
        approveLabel="Approve exit pass"
        approveDisabled={!pass.can.approve}
        rejectDisabled={!pass.can.reject}
        onApprove={approve}
        onReject={() => setRejecting(true)}
        onSettled={close}
        resetKey={round}
      />
      <RejectSheet
        testID="exit-pass-reject-sheet"
        visible={rejecting}
        onClose={() => setRejecting(false)}
        opener={rejectButton}
        title="Reject this exit pass?"
        subtitle={`${pass.person.name || 'The traveller'} will see your reason in CoraFlow.`}
        noteLabel={`Note for ${pass.person.name || 'the traveller'} (optional)`}
        confirmLabel="Reject exit pass"
        reasons={REJECT_REASONS}
        onSubmit={({ reason }) => {
          setRejecting(false);
          void decide(pass, 'reject', { reason });
          close();
        }}
      />
    </>
  );
}
