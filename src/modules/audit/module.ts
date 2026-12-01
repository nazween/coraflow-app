import { defineModule } from '@/lib/modules';

import { auditNoticeKeys } from './keys';
import { auditOutbox } from './outbox';
import {
  ACTIONS_ROUTE,
  AUDIT_HOME,
  INSPECTIONS_ROUTE,
  TEMPLATES_ROUTE,
  reportRoute,
  runRoute,
  sectionRoute,
} from './core/routes';
import { toId } from './schemas';

/**
 * CoraAudit (wave C, plan section 5; parity rows AUD-01 to AUD-90 over six app tasks). This is the manifest of the CORE task
 * (C-APP-AUD-01): the gateway client (`api.ts`), the query keys (`keys.ts`), the shared schemas (`schemas.ts`), the dates (`dates.ts`),
 * the offline writes (`outbox.ts`), the refusals the runner reacts to (`rejections.ts`), the audit home, the inspections list, the New
 * inspection sheet, the search and the people pickers (`core/`). The runner and report, the actions, issues and investigations, the
 * templates, the analytics, settings and activity log, and the schedules, assets and training are the other five tasks; they import the
 * core files and never edit them.
 *
 * `audit.menu` is the launcher key: the portal rule (role Admin, the audit management flag, or an audit role) and the More-sheet switch
 * `mobile_menu.audit`. A Super Admin has no CoraAudit access at all, as on the web. The Admin Home's "audits" card is drawn by Home from the
 * server's answer and opens `/m/audit`, so this manifest declares no `quickAction` and renders no Home card.
 *
 * The inspections, drafts and answers persist on the phone (offline work is the point of the runner); nothing persists in shared-device
 * mode (the foundation rule).
 *
 * Change notices: the gateway's entities (`inspection`, `template`, `action`, `issue`, `investigation`, `schedule`, `asset`, `training`
 * and `settings`) each make the queries of that family stale (`auditNoticeKeys` in keys.ts). An inspection notice also makes Home's summary
 * stale: the "audits" card counts the inspections in progress.
 *
 * Outbox kinds, which the runner enqueues and this module handles: `answers.save` (save_answers), `photo.upload` (the file upload) and
 * `inspection.complete` (complete_inspection).
 *
 * Web links: `/audit`, `/audit/run/:id`, `/audit/report/:id`, `/audit/inspection_report?id=`, `/audit/template_builder?id=`,
 * `/audit/actions?highlight=` and the section pages `/audit/<page>`.
 */
export default defineModule({
  id: 'audit',
  title: 'CoraAudit',
  icon: 'clip',
  group: 'operations',
  order: 20,
  entry: AUDIT_HOME,
  menuCap: 'audit.menu',
  keywords: ['inspection', 'audit', 'checklist', 'snagging', 'quality', 'minibar'],
  persist: true,
  onNotice: auditNoticeKeys,
  links: [
    { web: '/audit', app: () => AUDIT_HOME },
    { web: '/audit/run/:id', app: ({ id }) => (toId(id) === null ? AUDIT_HOME : runRoute(Number(id))) },
    { web: '/audit/report/:id', app: ({ id }) => (toId(id) === null ? AUDIT_HOME : reportRoute(Number(id))) },
    { web: '/audit/inspection_report', app: ({ id }) => (toId(id) === null ? INSPECTIONS_ROUTE : reportRoute(Number(id))) },
    { web: '/audit/template_builder', app: ({ id }) => (toId(id) === null ? TEMPLATES_ROUTE : `${TEMPLATES_ROUTE}/${Number(id)}`) },
    { web: '/audit/actions', app: ({ highlight }) => (toId(highlight) === null ? ACTIONS_ROUTE : `${ACTIONS_ROUTE}/${Number(highlight)}`) },
    { web: '/audit/:page', app: ({ page }) => sectionRoute(page) },
  ],
  outbox: auditOutbox,
});
