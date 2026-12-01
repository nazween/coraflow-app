import { defineModule } from '@/lib/modules';

import { departmentNoticeKeys } from './keys';

/**
 * Departments (DEPT-01 to DEPT-04): the list people pick their department from, with how many people are in each, and
 * add, rename and delete for HR.
 *
 * There is no launcher tile. `department.menu` is a key the server never grants, so the registry never shows the module
 * in the Apps tab; it is opened by route from the "•••" menu of Employees and from Settings, General. Designations are
 * not part of the app (decision D7: the website has no data for them).
 */
export default defineModule({
  id: 'department',
  title: 'Departments',
  icon: 'building',
  group: 'people',
  order: 30,
  entry: '/m/department',
  menuCap: 'department.menu',
  keywords: ['departments', 'teams', 'divisions'],
  // A notice from another phone refreshes the list, and the two forms that choose from it.
  onNotice: () => departmentNoticeKeys(),
  // A web link or a push that carries the website's page opens the screen.
  links: [{ web: '/form/departments/page', app: () => '/m/department' }],
});
