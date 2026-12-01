/** The routes of part 2. Modules reach each other by route only, so the paths are plain text. */
export const attendanceRoute = (id: number | string): string => `/m/activity/${id}/attendance`;
export const IMPORT_ROUTE = '/m/activity/import';
