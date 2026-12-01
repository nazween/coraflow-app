/**
 * The routes of the head-of-department screens. Modules reach each other by route string only; these are this folder's own,
 * written once so that a screen, a test and the deep link agree. The static segments (`new`, `birthdays`) win over `[id]`.
 */
export const HOD_HOME = '/m/employee/hod';
export const HOD_NEW = '/m/employee/hod/new';
export const HOD_BIRTHDAYS = '/m/employee/hod/birthdays';

/** `/m/employee/hod/501`. The id is a `users.id`, so it is digits; it is encoded all the same. */
export function hodProfileRoute(id: number | string): string {
  return `${HOD_HOME}/${encodeURIComponent(String(id))}`;
}

/** `/m/employee/hod/501/edit`. */
export function hodEditRoute(id: number | string): string {
  return `${hodProfileRoute(id)}/edit`;
}
