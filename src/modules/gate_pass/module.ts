import { defineModule } from '@/lib/modules';

import { InboxSection } from './components/InboxSection';
import { gatePassDetailRoot, gatePassKeys, gatePassListRoot, gatePassQrKey, gatePassQrRoot } from './keys';
import { APPROVE_KIND, CREATE_KIND, REJECT_KIND, approveHandler, createHandler, rejectHandler } from './outbox';

/** A route id from a web link: digits only, so nothing else is ever made into a route. */
const ID = /^\d+$/;

/**
 * Gate passes (wave B, section 3.2; GP-01 to GP-09): the list (All, Mine, To approve), a new pass in three steps with an
 * items editor, the detail with the approval route, approve and reject with Undo, the PDF, and the QR codes of the two forms the
 * receiver signs on the website.
 *
 * Inbox: the Gate passes section (`gate_pass.approve`) counts the passes that wait at the person's own step
 * (`gate_pass.pending` of the Inbox counts) and shows the first three.
 *
 * A `gate_pass` notice (a pass created, approved, rejected, or a form signed on the website) makes the lists, the pass, its
 * codes and the counts stale, and also the Inbox counts (something waits on a person) and Home's numbers. There is no polling
 * of its own. Persistence stays on, except for the QR links: they are capability URLs, and their query is marked
 * `persist: false` (`hooks.ts`).
 */
export default defineModule({
  id: 'gate_pass',
  title: 'Gate pass',
  icon: 'gate',
  group: 'everyday',
  order: 30,
  entry: '/m/gate_pass',
  menuCap: 'gate_pass.menu',
  keywords: ['jetty', 'supplier', 'items'],
  inbox: {
    title: 'Gate passes',
    cap: 'gate_pass.approve',
    count: (inbox) => inbox.counts['gate_pass.pending'] ?? 0,
    component: InboxSection,
  },
  onNotice: (notice) => [
    gatePassListRoot(),
    notice.id === null ? gatePassDetailRoot() : gatePassKeys.detail(notice.id),
    notice.id === null ? gatePassQrRoot() : gatePassQrKey(notice.id),
    gatePassKeys.counts(),
    ['notification', 'counts'],
    ['home', 'summary'],
  ],
  links: [
    { web: '/gatepass', app: () => '/m/gate_pass' },
    { web: '/gate-passes', app: () => '/m/gate_pass' },
    { web: '/gatepass/pending', app: () => '/m/gate_pass?tab=approvals' },
    { web: '/gatepass/show/:id', app: ({ id }) => (ID.test(id) ? `/m/gate_pass/${id}` : '/m/gate_pass') },
  ],
  outbox: { [CREATE_KIND]: createHandler, [APPROVE_KIND]: approveHandler, [REJECT_KIND]: rejectHandler },
});
