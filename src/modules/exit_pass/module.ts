import { defineModule } from '@/lib/modules';

import { InboxSection } from './flow/components/InboxSection';
import { flowOutbox } from './flow/outbox';
import './flow/register';
import { exitPassNoticeKeys } from './keys';
import { exitPassOutbox } from './outbox';

/**
 * Exit pass, part 1 (EXP-01 to EXP-05, EXP-15, EXP-16, wave B plan 3.1): the hub with the person's own passes, a new pass or the
 * edit of the one that waits for the HOD, the pass detail with its QR code, a request for other people (HODs and Admins) and the
 * list of every pass (the shared `sysadmin` account).
 *
 * Part 2 (task B-APP-03, `flow/`; EXP-06 to EXP-14 and NOTIF-05): the approvals (list, approve and reject with Undo), the gate
 * (scan, let through, stop) and Today's departures. It fills the slots in `slots.ts` (`flow/register`, imported below) and adds to
 * this manifest the Inbox section (the Approvals section of the Inbox tab), the four outbox kinds approve, reject, security_approve
 * and security_reject, and the three links of the web's approval and gate pages.
 *
 * There is no `quickAction`: Home's tiles are named by the server and open `/m/exit_pass/new`, `/m/exit_pass`, `/m/exit_pass/pending`,
 * `/m/exit_pass/security-check` and `/m/exit_pass/departures`.
 *
 * A notice about a pass makes the whole module stale (the lists, the pass, the form's open pass, the approvals, the gate, Today and
 * the counts: they all sit under the `exit_pass` key), and the Inbox counts and Home's summary with it, because a pass waits on an
 * approver.
 *
 * Part 1's four outbox kinds are `create` and `on_behalf` (they show as "Sending" rows on the hub until the server answers, and as
 * error rows when it refuses), `update` and `delete` (they change the cached pass at once and are put back when refused).
 */
export default defineModule({
  id: 'exit_pass',
  title: 'Exit pass',
  icon: 'exit',
  group: 'everyday',
  order: 20,
  entry: '/m/exit_pass',
  menuCap: 'exit_pass.menu',
  keywords: ['leave', 'island', 'out', 'pass'],
  onNotice: exitPassNoticeKeys,
  links: [
    { web: '/portal/exitpass', app: () => '/m/exit_pass/new' },
    { web: '/portal/exitpass/history', app: () => '/m/exit_pass' },
    { web: '/exitpass', app: () => '/m/exit_pass' },
    { web: '/portal/exitpass/pending', app: () => '/m/exit_pass/pending' },
    { web: '/portal/exitpass/securityCheck', app: () => '/m/exit_pass/security-check' },
    { web: '/portal/exitpass/todaysDeparture', app: () => '/m/exit_pass/departures' },
  ],
  inbox: {
    title: 'Exit passes',
    cap: 'exit_pass.approve',
    count: (inbox) => inbox.counts['exit_pass.pending'] ?? 0,
    component: InboxSection,
  },
  outbox: { ...exitPassOutbox, ...flowOutbox },
});
