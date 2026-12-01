/**
 * What a gate pass's status and stage look like on screen: the pill, the six steps of the approval route, and the facts.
 *
 * The server gives four steps (prepared, purchasing, finance, security). The pass then goes on to two forms that stay on the
 * website, so the route adds "Receiver form" and "Items received", worked out from the pass's `stage`:
 *
 *   stage                    Receiver form                          Items received
 *   purchasing .. security   waiting                                waiting
 *   receiver_pending         now (waiting for the receiver)         waiting
 *   items_received_pending   done (the receiver's name and time)    now (waiting for the person receiving the items)
 *   completed                done                                   done (that person's name and time)
 *   rejected                 left out (the pass never gets there)   left out
 */
import type { IconName, PillTone } from '@/ui';
import type { Step } from '@/features/workflow';
import { formatDate, formatDateTime } from '@/features/datetime';

import type { GatePass, GatePassRow, PassStage } from './schemas';

export interface PillLook {
  tone: PillTone;
  icon: IconName;
  label: string;
}

/** The words of the pill for each stage of a pass nobody is waiting on you for. */
const STAGE_PILLS: Record<PassStage, PillLook> = {
  purchasing: { tone: 'sky', icon: 'clock', label: 'Waiting for Purchasing' },
  finance: { tone: 'sky', icon: 'clock', label: 'Waiting for Finance' },
  security: { tone: 'sky', icon: 'clock', label: 'Waiting for Security' },
  receiver_pending: { tone: 'teal', icon: 'check', label: 'Approved' },
  items_received_pending: { tone: 'teal', icon: 'check', label: 'With the receiver' },
  completed: { tone: 'teal', icon: 'check-circle', label: 'Completed' },
  rejected: { tone: 'danger', icon: 'x', label: 'Rejected' },
};

/** The pill of a pass: "Waiting for you" when this person may decide it, else the stage's own words. */
export function pillFor(pass: Pick<GatePassRow, 'stage' | 'can'>): PillLook {
  if (pass.can.approve) return { tone: 'coral', icon: 'clock', label: 'Waiting for you' };
  return STAGE_PILLS[pass.stage];
}

/** One plain sentence of where the pass is. */
export function stageSentence(stage: PassStage): string {
  switch (stage) {
    case 'purchasing':
      return 'Waiting for Purchasing & Store to approve.';
    case 'finance':
      return 'Waiting for Finance to approve.';
    case 'security':
      return 'Waiting for Security to approve.';
    case 'receiver_pending':
      return 'Fully approved. The receiver signs the first form next.';
    case 'items_received_pending':
      return 'The receiver has signed. The person who gets the items signs the second form next.';
    case 'completed':
      return 'Both forms are signed. This gate pass is complete.';
    case 'rejected':
      return 'This gate pass was rejected.';
  }
}

export const STEP_LABELS: Record<string, string> = {
  prepared: 'Prepared',
  purchasing: 'Purchasing & Store',
  finance: 'Finance',
  security: 'Security',
  receiver: 'Receiver form',
  items_received: 'Items received',
};

/** The dot icons of the steps that have not been done yet. */
export const ROUTE_ICONS: Record<string, IconName> = {
  purchasing: 'building',
  finance: 'coins',
  security: 'shield',
  receiver: 'qr',
  items_received: 'gate',
};

/** The route of a pass: the server's four steps, then the two forms. Times are shown in Maldives time. */
export function routeSteps(pass: Pick<GatePass, 'steps' | 'stage' | 'receiver' | 'items_received'>): Step[] {
  const steps: Step[] = pass.steps.map((step) => ({
    key: step.key,
    label: STEP_LABELS[step.key] ?? step.label,
    state: step.state,
    by: step.by,
    at: step.at ? formatDateTime(step.at) : null,
    remarks: step.remarks,
  }));
  if (pass.stage === 'rejected') return steps;

  const stage = pass.stage;
  const receiverSigned = stage === 'items_received_pending' || stage === 'completed';
  const itemsSigned = stage === 'completed';
  steps.push({
    key: 'receiver',
    label: STEP_LABELS.receiver,
    state: receiverSigned ? 'done' : stage === 'receiver_pending' ? 'now' : 'waiting',
    by: receiverSigned ? (pass.receiver?.name ?? null) : stage === 'receiver_pending' ? 'the receiver' : null,
    at: receiverSigned && pass.receiver?.submitted_at ? formatDateTime(pass.receiver.submitted_at) : null,
    remarks: null,
  });
  steps.push({
    key: 'items_received',
    label: STEP_LABELS.items_received,
    state: itemsSigned ? 'done' : stage === 'items_received_pending' ? 'now' : 'waiting',
    by: itemsSigned ? (pass.items_received?.name ?? null) : stage === 'items_received_pending' ? 'the person receiving the items' : null,
    at: itemsSigned && pass.items_received?.submitted_at ? formatDateTime(pass.items_received.submitted_at) : null,
    remarks: null,
  });
  return steps;
}

/** "Return by Tue 15 Dec 2026", or null when no date was given. */
export function returnLine(estimatedReturnDate: string | null | undefined): string | null {
  if (!estimatedReturnDate) return null;
  const day = formatDate(estimatedReturnDate);
  return day === '' ? null : `Return by ${day}`;
}

/** "3 items" or "1 item". */
export function itemsLabel(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

/** The supplier's name, or a sentence when it is empty (an old pass). */
export function supplierLine(pass: Pick<GatePassRow, 'supplier'>): string {
  return pass.supplier.business_name.trim() === '' ? 'No supplier named' : pass.supplier.business_name;
}
