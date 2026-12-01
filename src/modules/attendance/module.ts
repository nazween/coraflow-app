import { defineModule } from '@/lib/modules';

import { InboxSection, inboxCount } from './inbox';
import { attendanceNoticeKeys } from './keys';
import { attendanceOutbox } from './outbox';

/**
 * Attendance sheets, the core and the staff screens (task C-APP-ATT-01; parity rows ATT-01 to ATT-07, ATT-11 and ATT-12, wave C
 * plan section 7): the list (My sheets, and by role To sign, Recently signed, Staff sheets and HR's approved sheets), a new sheet,
 * the sheet with its day-by-day autosave, the signature (sign again), submit and withdraw, share as PDF or Excel, and the Inbox
 * section "Attendance sheets". The review task (C-APP-ATT-02: the HOD's and HR's screens at /m/attendance/review/[id] and
 * /m/attendance/hr) builds on this module's api, keys and schemas and its read-only SheetView, and edits none of them.
 *
 * The module is never written to disk (`persist: false`): the sheets are other people's personal and payroll-adjacent data in bulk.
 *
 * A notice about a sheet makes the lists, the sheet and HR's list stale, and the Inbox counts, the notification counts and Home's
 * summary with them, because a submitted sheet waits on an HOD.
 *
 * The one outbox kind is `sheet.save`: the autosave of a draft's days (PATCH /attendance-sheets/{id}). Signing again, submit and
 * withdraw need the server's latest word, so they are online only and are not outbox kinds.
 */
export default defineModule({
  id: 'attendance',
  title: 'Attendance',
  icon: 'calcheck',
  group: 'everyday',
  order: 55,
  entry: '/m/attendance',
  menuCap: 'attendance.menu',
  keywords: ['sheet', 'timesheet', 'hr', 'overtime', 'duty', 'roster'],
  persist: false,
  onNotice: attendanceNoticeKeys,
  links: [
    { web: '/attendance-sheets', app: () => '/m/attendance' },
    { web: '/attendance-sheets/new', app: () => '/m/attendance/new' },
    { web: '/attendance-sheets/hr', app: () => '/m/attendance/hr' },
    { web: '/attendance-sheets/:id', app: ({ id }) => `/m/attendance/${id}` },
  ],
  inbox: {
    title: 'Attendance sheets',
    cap: 'attendance.sign',
    count: inboxCount,
    component: InboxSection,
  },
  outbox: attendanceOutbox,
});
