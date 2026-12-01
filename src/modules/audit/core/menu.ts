/**
 * The section menu of the audit home (task C-APP-AUD-01, acceptance 4): one row per page of CoraAudit, listed only when the person may
 * open it. Templates needs `audit.templates`, Analytics `audit.analytics`, Activity log `audit.activity_log` and Settings
 * `audit.settings`; every other page is open to everybody who can open CoraAudit (the lists and details read for anybody past the
 * portal's `audit` rule, and the screens hide their own write buttons by capability).
 */
import type { IconName } from '@/ui';

import type { SectionPage } from './routes';

export interface AuditSection {
  key: SectionPage;
  title: string;
  /** One line under the title. */
  subtitle: string;
  icon: IconName;
  route: string;
  /** The capability the page needs, or undefined when every audit user may open it. */
  cap?: string;
}

/** The pages in the website's order: working pages first, then the reports, then the administration. */
export const AUDIT_SECTIONS: readonly AuditSection[] = [
  { key: 'templates', title: 'Templates', subtitle: 'Checklists and their questions', icon: 'board', route: '/m/audit/templates', cap: 'audit.templates' },
  { key: 'inspections', title: 'Inspections', subtitle: 'In progress and completed', icon: 'calcheck', route: '/m/audit/inspections' },
  { key: 'actions', title: 'Actions', subtitle: 'Corrective actions to follow up', icon: 'tasks', route: '/m/audit/actions' },
  { key: 'issues', title: 'Issues', subtitle: 'Problems found outside an inspection', icon: 'alert', route: '/m/audit/issues' },
  { key: 'investigations', title: 'Investigations', subtitle: 'Root causes and resolutions', icon: 'search', route: '/m/audit/investigations' },
  { key: 'schedules', title: 'Schedules', subtitle: 'Inspections that repeat', icon: 'cal', route: '/m/audit/schedules' },
  { key: 'analytics', title: 'Analytics', subtitle: 'Scores, trends and flagged items', icon: 'chart', route: '/m/audit/analytics', cap: 'audit.analytics' },
  { key: 'assets', title: 'Assets', subtitle: 'Equipment and when it is next checked', icon: 'building', route: '/m/audit/assets' },
  { key: 'training', title: 'Training', subtitle: 'Programs, sessions and certificates', icon: 'book', route: '/m/audit/training' },
  { key: 'activity_log', title: 'Activity log', subtitle: 'Who did what, and when', icon: 'history', route: '/m/audit/activity_log', cap: 'audit.activity_log' },
  { key: 'settings', title: 'Settings', subtitle: 'Locations, notifications and e-mail', icon: 'gear', route: '/m/audit/settings', cap: 'audit.settings' },
];

/** The sections a person may open. `can` answers whether they hold a capability (`useCan`'s function, or `caps.can`). */
export function visibleSections(can: (cap: string) => boolean): AuditSection[] {
  return AUDIT_SECTIONS.filter((section) => section.cap === undefined || can(section.cap));
}
