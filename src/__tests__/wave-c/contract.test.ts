/**
 * C-INT-01 acceptance 2. Every function export of every Wave C api.ts is named in PLAN below.
 *
 * - `request`: called once with sample arguments. It must send at least one request, and each request must hit a route of
 *   routes.fixture.json (the portal route export) with the right method. A call that throws before it sends anything, or does
 *   not settle, is a failure, not a pass.
 * - `path`: a helper that only builds a download path, a URL or an outbox entry. It must send nothing, and the path it builds is
 *   matched against the export with the method the caller uses.
 * - `pure`: a helper that neither sends nor builds a path (body builders, parsers, formatters).
 *
 * An export missing from PLAN, or a PLAN name that is no longer exported, fails the test. A mismatch is listed with the module,
 * the function and the owning task (wave-C.md section 15). Product code is not changed from here.
 */
import { resetApiConfig } from '@/lib/api/config';
import * as accommodationApi from '@/modules/accommodation/api';
import * as attendanceApi from '@/modules/attendance/api';
import * as attendanceReviewApi from '@/modules/attendance/review/api';
import * as auditApi from '@/modules/audit/api';
import * as auditInsightsApi from '@/modules/audit/insights/api';
import * as auditManageApi from '@/modules/audit/manage/api';
import * as auditRunnerApi from '@/modules/audit/runner/api';
import * as auditTemplatesApi from '@/modules/audit/templates/api';
import * as auditWorkApi from '@/modules/audit/work/api';
import * as cityLedgerApi from '@/modules/city_ledger/api';
import * as fsmsApi from '@/modules/fsms/api';
import * as fsmsAdminApi from '@/modules/fsms/admin/api';
import * as hkApi from '@/modules/hk/api';
import * as hkAdminApi from '@/modules/hk/admin/api';
import * as hkMinibarApi from '@/modules/hk/minibar/api';
import * as myRoomApi from '@/modules/my_room/api';
import * as serviceChargeApi from '@/modules/service_charge/api';
import * as taMentionsApi from '@/modules/ta_mentions/api';
import * as transportApi from '@/modules/transport/api';

import { loadFixture, ownerOf, routeProblem, strictServer, useStrictServer, type FixtureRoute } from './kit';

type Verb = FixtureRoute['method'];

type Entry =
  | { kind: 'request'; call: (signal: AbortSignal) => unknown }
  | { kind: 'path'; method: Verb; build: () => unknown }
  | { kind: 'pure' };

const req = (call: (signal: AbortSignal) => unknown): Entry => ({ kind: 'request', call });
const at = (method: Verb, build: () => unknown): Entry => ({ kind: 'path', method, build });
const PURE: Entry = { kind: 'pure' };

/** How long one call may take. The fake server answers at once, so a call that is still running is stuck. */
const SETTLE_MS = 5000;

/** Sample values. Made-up people only. */
const STAFF = 'TEST0001';
const MONTH = '2026-11';
const DAY = '2026-11-26';
const KEY = 'idem-sample-1';
const IMAGE = { uri: 'file:///sample.jpg', name: 'sample.jpg', mimeType: 'image/jpeg' };
const PERIOD = { start: '2026-10-21', end: '2026-11-20' };

/**
 * Requests that leave the Wave C route export on purpose: they call a route of an earlier wave. The test asserts that exactly
 * these show up, so a fixed one or a new one changes the result. Each is also a `test.failing` case below.
 */
const KNOWN_CROSS_WAVE: { spec: string; fn: string; request: string; owner: string; why: string }[] = [
  {
    spec: 'fsms/admin/api',
    fn: 'staffSearch',
    request: 'GET /events/staff-search',
    owner: 'C-APP-FSMS-02',
    why: 'the access picker uses the Wave B events staff search, which needs event.create',
  },
];

const PLAN: Record<string, { ns: object; entries: Record<string, Entry> }> = {
  'hk/api': {
    ns: hkApi,
    entries: {
      isAttendantKind: PURE,
      fetchRooms: req((s) => hkApi.fetchRooms('morning', s)),
      fetchVisits: req((s) => hkApi.fetchVisits(s)),
      fetchNotes: req((s) => hkApi.fetchNotes(['101'], s)),
      sheetOf: PURE,
      sheetBody: PURE,
      inBody: PURE,
      dayOf: PURE,
      addressOf: PURE,
      noteBody: PURE,
    },
  },
  'hk/minibar/api': {
    ns: hkMinibarApi,
    entries: {
      cardPath: at('POST', () => hkMinibarApi.cardPath('101', 'save')),
      fetchBoard: req((s) => hkMinibarApi.fetchBoard(s)),
      sheetOf: PURE,
      saveBody: PURE,
      secondBody: PURE,
      eventBody: PURE,
      progressBody: PURE,
      adminBody: PURE,
      postEvent: req(() => hkMinibarApi.postEvent('101', { event: 'open', entry_date: DAY })),
      patchProgress: req(() => hkMinibarApi.patchProgress('101', { entry_date: DAY, items: { water: 1 } })),
      adminClear: req(() => hkMinibarApi.adminClear('101', 1, DAY)),
      adminOpenSecond: req(() => hkMinibarApi.adminOpenSecond('101', 1, DAY)),
    },
  },
  'hk/admin/api': {
    ns: hkAdminApi,
    entries: {
      fetchDashboard: req((s) => hkAdminApi.fetchDashboard(DAY, s)),
      fetchRoomsBoard: req((s) => hkAdminApi.fetchRoomsBoard(s)),
      fetchAttendants: req((s) => hkAdminApi.fetchAttendants(s)),
      fetchGateway: req((s) => hkAdminApi.fetchGateway(s)),
      fetchEditor: req((s) => hkAdminApi.fetchEditor(7, s)),
      fetchLogStatus: req((s) => hkAdminApi.fetchLogStatus(DAY, 'morning', s)),
      fetchReport: req((s) => hkAdminApi.fetchReport('minibar', { from: '2026-11-01', to: DAY, room: '101' }, s)),
      updateVisit: req(() => hkAdminApi.updateVisit(7, { note: 'Sample note' } as never)),
      resetVisit: req(() => hkAdminApi.resetVisit(7, 'Sample reason', KEY)),
      saveReminders: req(() => hkAdminApi.saveReminders({ enabled: true, user_ids: [1] } as never)),
      saveLogReminders: req(() => hkAdminApi.saveLogReminders({ log_enabled: true, log_user_ids: [1] } as never)),
    },
  },
  'audit/api': {
    ns: auditApi,
    entries: {
      isReadAction: PURE,
      isWriteAction: PURE,
      base64UrlEncode: PURE,
      encodeInput: PURE,
      readQuery: PURE,
      auditRead: req((s) => auditApi.auditRead('get_locations', { page: 1, input: { a: 1 } }, { signal: s })),
      auditWrite: req((s) => auditApi.auditWrite('delete_location', { id: 1 }, { idempotencyKey: KEY, signal: s })),
      auditUpload: req((s) => auditApi.auditUpload(new FormData(), { idempotencyKey: KEY, signal: s })),
    },
  },
  'audit/runner/api': {
    ns: auditRunnerApi,
    entries: {
      accessPath: at('GET', () => auditRunnerApi.accessPath(7)),
      pdfPath: at('GET', () => auditRunnerApi.pdfPath(7)),
      inspectionKey: PURE,
      accessKey: PURE,
      getInspectionAccess: req((s) => auditRunnerApi.getInspectionAccess(7, s)),
      isNotFound: PURE,
      fetchInspection: req((s) => auditRunnerApi.fetchInspection(7, s)),
      deleteInspectionPhoto: req(() => auditRunnerApi.deleteInspectionPhoto(3)),
      saveAnnotatedPhoto: req(() => auditRunnerApi.saveAnnotatedPhoto(3, 'aGVsbG8')),
      saveSignature: req(() => auditRunnerApi.saveSignature(7, 'aGVsbG8', { signer_name: 'Sample Signer' })),
      sendInspectionReport: req(() =>
        auditRunnerApi.sendInspectionReport({ inspection_id: 7, to: 'sample@example.invalid', subject: 'Sample', message: 'Sample' }, KEY),
      ),
      fetchReportStatus: req((s) => auditRunnerApi.fetchReportStatus('sample-token', s)),
      fetchEmailTemplates: req((s) => auditRunnerApi.fetchEmailTemplates(s)),
    },
  },
  'audit/work/api': {
    ns: auditWorkApi,
    entries: {
      fetchLocations: req((s) => auditWorkApi.fetchLocations(s)),
      fetchActions: req((s) => auditWorkApi.fetchActions({ status: 'open', priority: 'all' } as never, s)),
      fetchAction: req((s) => auditWorkApi.fetchAction(7, s)),
      fetchIssues: req((s) => auditWorkApi.fetchIssues({ status: 'open', category: 'all' } as never, s)),
      fetchIssue: req((s) => auditWorkApi.fetchIssue(7, s)),
      fetchInvestigations: req((s) => auditWorkApi.fetchInvestigations(s)),
      fetchInvestigation: req((s) => auditWorkApi.fetchInvestigation(7, s)),
      fetchInspection: req((s) => auditWorkApi.fetchInspection(7, s)),
      fetchHistory: req((s) => auditWorkApi.fetchHistory(1, s)),
      fetchRecordHistory: req((s) => auditWorkApi.fetchRecordHistory('action' as never, 7, s)),
      saveAction: req(() => auditWorkApi.saveAction(SAMPLE.action as never, undefined, KEY)),
      changeActionStatus: req(() => auditWorkApi.changeActionStatus(7, 'completed' as never, KEY)),
      commentOnAction: req(() => auditWorkApi.commentOnAction(7, 'Sample comment', KEY)),
      deleteAction: req(() => auditWorkApi.deleteAction(7, KEY)),
      saveIssue: req(() => auditWorkApi.saveIssue(SAMPLE.issue as never, SAMPLE.issueTarget as never, KEY)),
      changeIssueStatus: req(() => auditWorkApi.changeIssueStatus(SAMPLE.issueDetail as never, 'in_progress' as never, KEY)),
      resolveIssue: req(() => auditWorkApi.resolveIssue(7, KEY)),
      commentOnIssue: req(() => auditWorkApi.commentOnIssue(7, 'Sample comment', KEY)),
      deleteIssue: req(() => auditWorkApi.deleteIssue(7, KEY)),
      saveInvestigation: req(() => auditWorkApi.saveInvestigation(SAMPLE.investigation as never, 7, KEY)),
      stepInvestigation: req(() => auditWorkApi.stepInvestigation(SAMPLE.investigationRow as never, 'in_progress' as never, KEY)),
      deleteInvestigation: req(() => auditWorkApi.deleteInvestigation(7, KEY)),
      uploadWorkPhoto: req(() => auditWorkApi.uploadWorkPhoto(IMAGE, 'issue_photo', KEY)),
    },
  },
  'audit/templates/api': {
    ns: auditTemplatesApi,
    entries: {
      templateNotice: PURE,
      fetchTemplate: req((s) => auditTemplatesApi.fetchTemplate(7, s)),
      saveTemplate: req(() => auditTemplatesApi.saveTemplate({ name: 'Sample', sections: [] } as never, KEY)),
      setTemplatePublished: req(() => auditTemplatesApi.setTemplatePublished(7, true, KEY)),
      deleteTemplate: req(() => auditTemplatesApi.deleteTemplate(7, KEY)),
    },
  },
  'audit/insights/api': {
    ns: auditInsightsApi,
    entries: {
      fetchLocations: req((s) => auditInsightsApi.fetchLocations(s)),
      fetchTemplates: req((s) => auditInsightsApi.fetchTemplates(true, s)),
      analyticsParams: PURE,
      fetchAnalyticsSummary: req((s) => auditInsightsApi.fetchAnalyticsSummary(30, 7, s)),
      fetchScoreTrends: req((s) => auditInsightsApi.fetchScoreTrends(30, null, s)),
      fetchTemplatePerformance: req((s) => auditInsightsApi.fetchTemplatePerformance(30, null, s)),
      fetchLocationPerformance: req((s) => auditInsightsApi.fetchLocationPerformance(30, null, s)),
      fetchSectionPerformance: req((s) => auditInsightsApi.fetchSectionPerformance(30, null, s)),
      fetchFlaggedItems: req((s) => auditInsightsApi.fetchFlaggedItems(30, null, s)),
      fetchMostUsedItems: req((s) => auditInsightsApi.fetchMostUsedItems(30, null, s)),
      activityParams: PURE,
      fetchActivity: req((s) => auditInsightsApi.fetchActivity({ userId: 1, actionType: 'create', dateFrom: '2026-11-01', dateTo: DAY, page: 1 }, s)),
      fetchSettings: req((s) => auditInsightsApi.fetchSettings(s)),
      fetchSystemSettings: req((s) => auditInsightsApi.fetchSystemSettings(s)),
      fetchPortalUsers: req((s) => auditInsightsApi.fetchPortalUsers(s)),
      fetchRoles: req((s) => auditInsightsApi.fetchRoles(s)),
      fetchEmailTemplates: req((s) => auditInsightsApi.fetchEmailTemplates(s)),
      fetchEmailTemplate: req((s) => auditInsightsApi.fetchEmailTemplate(7, s)),
      saveLocation: req(() => auditInsightsApi.saveLocation({ name: 'Sample', description: '', address: '' } as never, KEY)),
      deleteLocation: req(() => auditInsightsApi.deleteLocation(7, KEY)),
      saveAuditSettings: req(() => auditInsightsApi.saveAuditSettings({ pass_mark: '80' }, { pass_mark: '85' }, KEY)),
      saveSystemSettings: req(() => auditInsightsApi.saveSystemSettings({ company_name: 'Sample Resort', scoring_method: 'percent' }, KEY)),
      saveNotificationPrefs: req(() => auditInsightsApi.saveNotificationPrefs({} as never, KEY)),
      saveEmailTemplate: req(() => auditInsightsApi.saveEmailTemplate({ name: 'Sample', subject: 'Sample', body: 'Sample', recipients: '' } as never, null, KEY)),
      deleteEmailTemplate: req(() => auditInsightsApi.deleteEmailTemplate(7, KEY)),
    },
  },
  'audit/manage/api': {
    ns: auditManageApi,
    entries: {
      fetchSchedules: req((s) => auditManageApi.fetchSchedules(s)),
      saveSchedule: req(() => auditManageApi.saveSchedule(SAMPLE.schedule as never, undefined, KEY)),
      deleteSchedule: req(() => auditManageApi.deleteSchedule(7, KEY)),
      fetchAssets: req((s) => auditManageApi.fetchAssets({ search: 'sam', category: 'kitchen', locationId: 1 }, s)),
      saveAsset: req(() => auditManageApi.saveAsset(SAMPLE.asset as never, 7, KEY)),
      deleteAsset: req(() => auditManageApi.deleteAsset(7, KEY)),
      fetchPrograms: req((s) => auditManageApi.fetchPrograms(s)),
      saveProgram: req(() => auditManageApi.saveProgram(SAMPLE.program as never, undefined, KEY)),
      deleteProgram: req(() => auditManageApi.deleteProgram(7, KEY)),
      fetchSessions: req((s) => auditManageApi.fetchSessions(s)),
      saveSession: req(() => auditManageApi.saveSession(SAMPLE.session as never, undefined, KEY)),
      fetchAttendance: req((s) => auditManageApi.fetchAttendance(7, s)),
      saveAttendance: req(() => auditManageApi.saveAttendance(SAMPLE.attendance as never, KEY)),
      fetchCertifications: req((s) => auditManageApi.fetchCertifications(s)),
    },
  },
  'fsms/api': {
    ns: fsmsApi,
    entries: {
      encodeInput: PURE,
      readQuery: PURE,
      fsmsRead: req((s) => fsmsApi.fsmsRead('board', { outlet_id: 2, date: DAY }, { signal: s })),
      fsmsWrite: req((s) => fsmsApi.fsmsWrite('submit', { record_id: 7 }, { idempotencyKey: KEY, signal: s })),
      fsmsBootstrap: req((s) => fsmsApi.fsmsBootstrap({ signal: s })),
      fetchBoard: req((s) => fsmsApi.fetchBoard(2, DAY, s)),
      fetchRecord: req((s) => fsmsApi.fetchRecord(7, s)),
      fetchDayLog: req((s) => fsmsApi.fetchDayLog(2, DAY, s)),
      fetchSheet: req((s) => fsmsApi.fetchSheet(2, 'temp_log', MONTH, s)),
      evaluateValues: req((s) => fsmsApi.evaluateValues({ outlet_id: 2, form: 'temp_log', values: { temp: 4 } } as never, s)),
      saveEntryEntry: at('POST', () => fsmsApi.saveEntryEntry({ record_id: 7, values: {} } as never)),
      deleteEntry: req(() => fsmsApi.deleteEntry(7, 'Sample reason')),
      submitRecord: req(() => fsmsApi.submitRecord(7)),
      verifyRecord: req(() => fsmsApi.verifyRecord(7)),
      rejectRecord: req(() => fsmsApi.rejectRecord(7, 'Sample reason')),
      reopenRecord: req(() => fsmsApi.reopenRecord(7, 'Sample reason')),
    },
  },
  'fsms/admin/api': {
    ns: fsmsAdminApi,
    entries: {
      fetchReport: req((s) => fsmsAdminApi.fetchReport(2, MONTH, s)),
      fetchSettings: req((s) => fsmsAdminApi.fetchSettings(s)),
      fetchAccess: req((s) => fsmsAdminApi.fetchAccess(s)),
      saveSettings: req((s) => fsmsAdminApi.saveSettings({ section: 'outlets', outlets: [] } as never, { idempotencyKey: KEY, signal: s })),
      saveAccess: req((s) => fsmsAdminApi.saveAccess({ staff_id: STAFF, roles: [] } as never, { idempotencyKey: KEY, signal: s })),
      staffSearch: req((s) => fsmsAdminApi.staffSearch('sam', s)),
      exportQuery: PURE,
      exportUrlFor: at('GET', () => fsmsAdminApi.exportUrlFor(2, MONTH, 'temp_log')),
      exportFileName: PURE,
    },
  },
  'attendance/api': {
    ns: attendanceApi,
    entries: {
      sheetPath: at('GET', () => attendanceApi.sheetPath(7)),
      fetchSheets: req((s) => attendanceApi.fetchSheets(s)),
      fetchNewForm: req((s) => attendanceApi.fetchNewForm(STAFF, s)),
      fetchSheet: req((s) => attendanceApi.fetchSheet(7, s)),
      createSheet: req(() => attendanceApi.createSheet({ period_start: PERIOD.start } as never, KEY)),
      redrawSignature: req(() => attendanceApi.redrawSignature(7, 'data:image/png;base64,aGVsbG8')),
      submitSheet: req(() => attendanceApi.submitSheet(7)),
      withdrawSheet: req(() => attendanceApi.withdrawSheet(7)),
      saveEntry: at('PATCH', () => attendanceApi.saveEntry(7, { days: { [DAY]: { status: 'P' } } } as never)),
      sheetIdOfPath: PURE,
      signatureUrl: at('GET', () => attendanceApi.signatureUrl(7, 'staff')),
      signatureSource: at('GET', () => attendanceApi.signatureSource(7, 'hod')),
      exportFileName: PURE,
    },
  },
  'attendance/review/api': {
    ns: attendanceReviewApi,
    entries: {
      noteProblem: PURE,
      noteToSend: PURE,
      pdfCapSentence: PURE,
      hrQueryParams: PURE,
      isAlreadyHandled: PURE,
      signSheet: req(() => attendanceReviewApi.signSheet(7, { use_last: true }, KEY)),
      sendBackSheet: req(() => attendanceReviewApi.sendBackSheet(7, 'Sample note', KEY)),
      returnSheet: req(() => attendanceReviewApi.returnSheet(7, 'Sample note', KEY)),
      fetchHrList: req((s) => attendanceReviewApi.fetchHrList({ period: PERIOD.start, department: 'Front Office', status: 'submitted' } as never, s)),
      isHrStatus: PURE,
      parseHrList: PURE,
    },
  },
  'transport/api': {
    ns: transportApi,
    entries: {
      UnreadableAnswerError: PURE,
      fetchMonth: req((s) => transportApi.fetchMonth(MONTH, s)),
      fetchSettings: req((s) => transportApi.fetchSettings(s)),
      fetchReport: req((s) => transportApi.fetchReport(MONTH, s)),
      tripCreateEntry: at('POST', () => transportApi.tripCreateEntry({ date: DAY } as never)),
      refuelCreateEntry: at('POST', () => transportApi.refuelCreateEntry({ date: DAY, litres: 10 } as never)),
      updateTrip: req(() => transportApi.updateTrip(7, { note: 'Sample note' } as never)),
      deleteTrip: req(() => transportApi.deleteTrip(7)),
      deleteRefuel: req(() => transportApi.deleteRefuel(7)),
      closeMonth: req(() => transportApi.closeMonth(MONTH)),
      unlockMonth: req(() => transportApi.unlockMonth(MONTH)),
      saveSettings: req(() => transportApi.saveSettings({ fuel_price: 10 } as never)),
      monthTitle: PURE,
      monthShortTitle: PURE,
      exportDownload: at('GET', () => transportApi.exportDownload(MONTH)),
    },
  },
  'accommodation/api': {
    ns: accommodationApi,
    entries: {
      fetchOverview: req((s) => accommodationApi.fetchOverview(s)),
      fetchAssignableUsers: req((s) => accommodationApi.fetchAssignableUsers('sam', s)),
      createRooms: req(() => accommodationApi.createRooms({ block_id: 1, room_number: '101', capacity: 2 } as never, KEY)),
      updateRoom: req(() => accommodationApi.updateRoom(7, { room_number: '101', capacity: 2, notes: null, captain_exempt: false }, KEY)),
      deleteRoom: req(() => accommodationApi.deleteRoom(7, KEY)),
      flagRoom: req(() => accommodationApi.flagRoom(7, 'Sample', KEY)),
      addOccupant: req(() => accommodationApi.addOccupant(7, { guest_name: 'Sample Guest' }, KEY)),
      removeOccupant: req(() => accommodationApi.removeOccupant(3, KEY)),
      setCaptain: req(() => accommodationApi.setCaptain(7, 3, KEY)),
      removeCaptain: req(() => accommodationApi.removeCaptain(7, KEY)),
      uploadPhoto: req(() => accommodationApi.uploadPhoto(7, IMAGE, KEY)),
      deletePhoto: req(() => accommodationApi.deletePhoto(3, KEY)),
      rotateCaptains: req(() => accommodationApi.rotateCaptains(KEY)),
    },
  },
  'my_room/api': {
    ns: myRoomApi,
    entries: {
      toMyRoom: PURE,
      fetchMyRoom: req((s) => myRoomApi.fetchMyRoom(s)),
    },
  },
  'city_ledger/api': {
    ns: cityLedgerApi,
    entries: {
      pageOf: PURE,
      pagingOf: PURE,
      toTransaction: PURE,
      fetchLedgerPage: req((s) => cityLedgerApi.fetchLedgerPage(MONTH, '2', s)),
      fetchCurrent: req((s) => cityLedgerApi.fetchCurrent(s)),
      saveLimit: req(() => cityLedgerApi.saveLimit({ enabled: true, limit: 100 } as never)),
      fetchAdminPage: req((s) => cityLedgerApi.fetchAdminPage(MONTH, 'sam', '2', s)),
      staffPath: at('GET', () => cityLedgerApi.staffPath(STAFF)),
      fetchStaffLedger: req((s) => cityLedgerApi.fetchStaffLedger(STAFF, MONTH, s)),
      transactionPath: at('PATCH', () => cityLedgerApi.transactionPath(7)),
      updateAmount: req(() => cityLedgerApi.updateAmount(7, 12.5)),
      exportRequest: at('GET', () => cityLedgerApi.exportRequest(MONTH, 'xlsx')),
    },
  },
  'service_charge/api': {
    ns: serviceChargeApi,
    entries: {
      monthPath: at('DELETE', () => serviceChargeApi.monthPath(7)),
      fetchServiceCharge: req((s) => serviceChargeApi.fetchServiceCharge(s)),
      fetchCurrent: req((s) => serviceChargeApi.fetchCurrent(s)),
      fetchManagePage: req((s) => serviceChargeApi.fetchManagePage(2, s)),
      saveMonth: req(() => serviceChargeApi.saveMonth({ month: MONTH, amount: 100, notes: '' } as never, KEY)),
      deleteMonth: req(() => serviceChargeApi.deleteMonth(7, KEY)),
    },
  },
  'ta_mentions/api': {
    ns: taMentionsApi,
    entries: {
      envelope: PURE,
      fetchLog: req((s) => taMentionsApi.fetchLog(s)),
      fetchEmployees: req((s) => taMentionsApi.fetchEmployees('sam', s)),
      fetchMine: req((s) => taMentionsApi.fetchMine(s)),
      fetchCurrent: req((s) => taMentionsApi.fetchCurrent(s)),
      fetchBatchPage: req((s) => taMentionsApi.fetchBatchPage(2, s)),
      pageOf: PURE,
      fetchBatch: req((s) => taMentionsApi.fetchBatch(7, s)),
      createBatch: req(() => taMentionsApi.createBatch({ month: MONTH, entries: [] } as never, KEY)),
      updateBatch: req(() => taMentionsApi.updateBatch(7, { month: MONTH, entries: [] } as never, KEY)),
      deleteBatch: req(() => taMentionsApi.deleteBatch(7, KEY)),
    },
  },
};

/** Form values and records the audit body builders read. Loose on purpose: only the shape a builder touches matters here. */
const SAMPLE = {
  action: { title: 'Sample', description: '', priority: 'medium', status: 'open', due_date: DAY, assigned_to: null, location_id: null },
  issue: { title: 'Sample', description: '', category: 'safety', severity: 'low', location_id: null, assigned_to: null, due_date: null, photo_ids: [] },
  issueTarget: { id: undefined },
  issueDetail: { id: 7, title: 'Sample', status: 'open', location_id: null, assigned_to: null, due_date: null },
  investigation: { title: 'Sample', description: '', issue_id: null, lead_id: null, status: 'open' },
  investigationRow: { id: 7, title: 'Sample', status: 'open', issue_id: null, lead_id: null },
  schedule: { template_id: 1, location_id: 1, frequency: 'weekly', assigned_to: null, start_date: DAY, active: true },
  asset: { name: 'Sample', category: 'kitchen', location_id: 1, serial: '', notes: '' },
  program: { name: 'Sample', description: '', required: false },
  session: { program_id: 1, date: DAY, trainer: 'Sample', notes: '' },
  attendance: { session_id: 7, user_id: 1, attended: true },
};

interface Outcome {
  value?: unknown;
  error?: unknown;
  timedOut: boolean;
}

async function settle(run: () => unknown): Promise<Outcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stuck = new Promise<Outcome>((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), SETTLE_MS);
  });
  const work = (async (): Promise<Outcome> => {
    try {
      return { value: await run(), timedOut: false };
    } catch (error) {
      return { error, timedOut: false };
    }
  })();
  try {
    return await Promise.race([work, stuck]);
  } finally {
    clearTimeout(timer);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The API path of what a path helper builds: a path, a URL, an object with `path` or `uri`, or an outbox entry. */
function builtPath(value: unknown): { method?: string; path: string } | null {
  let raw: unknown = value;
  let method: string | undefined;
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    raw = record.path ?? record.uri;
    if (typeof record.method === 'string') method = record.method;
  }
  if (typeof raw !== 'string') return null;
  const marker = raw.indexOf('/api/v1');
  const rest = marker >= 0 ? raw.slice(marker + '/api/v1'.length) : raw;
  return { method, path: rest.split(/[?#]/)[0] };
}

function functionNames(ns: object): string[] {
  return Object.keys(ns)
    .filter((name) => typeof (ns as Record<string, unknown>)[name] === 'function')
    .sort();
}

describe('Wave C api.ts functions stay on the route export', () => {
  const routes = loadFixture();
  const server = strictServer(routes);

  beforeEach(() => {
    server.log.length = 0;
    useStrictServer(server);
  });

  afterAll(() => {
    resetApiConfig();
  });

  it('PLAN names every function export, and only exports', () => {
    const gaps: string[] = [];
    for (const [spec, { ns, entries }] of Object.entries(PLAN)) {
      const exported = functionNames(ns);
      for (const name of exported) if (!(name in entries)) gaps.push(`${spec} ${name} is exported but not in PLAN`);
      for (const name of Object.keys(entries)) if (!exported.includes(name)) gaps.push(`${spec} ${name} is in PLAN but not an exported function`);
    }
    expect(gaps).toEqual([]);
  });

  it('a helper listed as pure sends nothing, even when called without arguments', async () => {
    const gaps: string[] = [];
    for (const [spec, { ns, entries }] of Object.entries(PLAN)) {
      for (const [name, entry] of Object.entries(entries)) {
        if (entry.kind !== 'pure') continue;
        const fn = (ns as Record<string, unknown>)[name];
        if (typeof fn !== 'function') continue;
        const before = server.log.length;
        // Most helpers throw on missing arguments; only a request matters here.
        await settle(() => Reflect.apply(fn, undefined, []));
        if (server.log.length > before) gaps.push(`${spec} ${name} is listed as pure but sent a request`);
      }
    }
    expect(gaps).toEqual([]);
  });

  it.each(Object.keys(PLAN))('%s: every request function sends, and every request is on the export', async (spec) => {
    const { entries } = PLAN[spec];
    const owner = ownerOf(spec);
    const gaps: string[] = [];
    let requests = 0;

    for (const [name, entry] of Object.entries(entries)) {
      if (entry.kind === 'pure') continue;
      const controller = new AbortController();
      const before = server.log.length;
      const outcome = await settle(() => (entry.kind === 'request' ? entry.call(controller.signal) : entry.build()));
      controller.abort();
      const sent = server.log.slice(before);
      const where = `${spec} ${name}`;
      if (outcome.timedOut) gaps.push(`${where}: did not settle within ${SETTLE_MS} ms (owner ${owner})`);

      if (entry.kind === 'request') {
        if (sent.length === 0) {
          const why = outcome.error === undefined ? 'returned without a request' : `threw before a request: ${messageOf(outcome.error)}`;
          gaps.push(`${where}: sent no request, ${why} (owner ${owner})`);
        }
        requests += sent.length;
        for (const hit of sent) {
          const problem = routeProblem(routes, hit.method, hit.path);
          if (problem) gaps.push(`${where}: ${problem} (owner ${owner})`);
        }
        continue;
      }

      if (sent.length > 0) gaps.push(`${where}: a path helper sent ${sent.length} request(s) (owner ${owner})`);
      if (outcome.error !== undefined) gaps.push(`${where}: threw ${messageOf(outcome.error)} (owner ${owner})`);
      const built = builtPath(outcome.value);
      if (!built) {
        if (!outcome.timedOut && outcome.error === undefined) gaps.push(`${where}: built no path (owner ${owner})`);
        continue;
      }
      if (built.method !== undefined && built.method !== entry.method) gaps.push(`${where}: builds ${built.method}, PLAN says ${entry.method} (owner ${owner})`);
      const problem = routeProblem(routes, built.method ?? entry.method, built.path);
      if (problem) gaps.push(`${where}: ${problem} (owner ${owner})`);
    }

    const known = KNOWN_CROSS_WAVE.filter((item) => item.spec === spec);
    const unexpected = gaps.filter((text) => !known.some((item) => text.startsWith(`${spec} ${item.fn}: ${item.request} `)));
    expect(unexpected).toEqual([]);
    // A known cross-wave request must still show up: when it is fixed, the list (and the README) must change too.
    for (const item of known) expect(gaps.some((text) => text.startsWith(`${spec} ${item.fn}: ${item.request} is not in the route export`))).toBe(true);
    const requestCount = Object.values(entries).filter((entry) => entry.kind === 'request').length;
    expect(requests).toBeGreaterThanOrEqual(requestCount);
  });

  for (const item of KNOWN_CROSS_WAVE) {
    // Fails today on purpose (C-INT-01 brief): the gap stays visible and the build stays green. Owner in the title.
    test.failing(`${item.spec} ${item.fn} stays on the Wave C route export (owner ${item.owner}: ${item.why})`, async () => {
      const entry = PLAN[item.spec].entries[item.fn];
      if (entry.kind !== 'request') throw new Error(`${item.fn} is not a request in PLAN`);
      const controller = new AbortController();
      const before = server.log.length;
      await settle(() => entry.call(controller.signal));
      controller.abort();
      const sent = server.log.slice(before);
      expect(sent.length).toBeGreaterThan(0);
      for (const hit of sent) expect(routeProblem(routes, hit.method, hit.path)).toBeNull();
    });
  }
});
