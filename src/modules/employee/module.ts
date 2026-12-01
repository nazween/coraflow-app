import { defineModule } from '@/lib/modules';

import { EMPLOYEE_HOD_ROOT, employeeKeys } from './keys';
import { STATUS_KIND, statusOutboxHandler } from './status';

/**
 * The Employees module (wave D, section 5.1): the HR list and cards, add, profile, edit, photo, reset password, status and
 * delete; the head-of-department screens (`hod/`, task D-APP-02) live in the same module.
 *
 * HR data: `persist: false` keeps every employee query off the disk, and every screen blocks screenshots.
 */
export default defineModule({
  id: 'employee',
  title: 'Employees',
  icon: 'people',
  group: 'people',
  order: 10,
  entry: '/m/employee',
  menuCap: 'employee.menu',
  keywords: ['staff', 'people', 'hr', 'team', 'directory', 'birthdays'],
  persist: false,
  // A notice with an id refreshes that person; one without (the website deleted by query) refreshes every detail.
  onNotice: (notice) => [
    employeeKeys.list(),
    notice.id === null ? employeeKeys.custom('detail') : employeeKeys.detail(notice.id),
    [...EMPLOYEE_HOD_ROOT],
  ],
  // The website's employee lists open the module; the module sends a head of department on to their own list.
  links: [
    { web: '/all/employee/list', app: () => '/m/employee' },
    { web: '/hod/employee/list', app: () => '/m/employee' },
  ],
  outbox: { [STATUS_KIND]: statusOutboxHandler },
});
