import React from 'react';

import type { DetailFooterProps } from '../../slots';
import { ApproverFooter } from './ApproverFooter';
import { GateFooter } from './GateFooter';

/**
 * What goes in the footer of a pass's detail (the slot part 1 draws it in): the approver's Reject and Approve when the pass says
 * `can.approve` or `can.reject`, the gate's Let through and Stop when it says `can.security_approve` or `can.security_reject`. The
 * server gives one person one of the two for one pass; if it ever gave both, the approval comes first, because a pass that waits for an
 * approver is not ready for the gate.
 */
export function DetailFooter({ pass, close }: DetailFooterProps) {
  const { approve, reject, security_approve: letThrough, security_reject: stop } = pass.can;
  if (approve || reject) return <ApproverFooter pass={pass} close={close} />;
  if (letThrough || stop) return <GateFooter pass={pass} close={close} />;
  return null;
}
