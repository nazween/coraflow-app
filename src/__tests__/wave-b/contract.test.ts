/**
 * B-APP-30 (side check for REPORT.md): every write the eight modules queue in the outbox is an endpoint that wave-B.md section 3 defines,
 * with the same method and path, and every outbox kind it names has a handler in the module's manifest.
 *
 * The endpoint tables of the plan are read from the file, so a change in either place shows here.
 */
import fs from 'node:fs';

import type { EnqueueInput } from '@/lib/outbox';
import { createRegistry, type ModuleManifest } from '@/lib/modules';
import { createEntry as activityCreate, deleteEntry as activityDelete, moveEntry, updateEntry as activityUpdate } from '@/modules/activity/api';
import { addEntry, removeEntry } from '@/modules/activity/extras/api';
import activity from '@/modules/activity/module';
import { cancelEntry, createEntry as buggyCreate, updateEntry as buggyUpdate } from '@/modules/buggy/api';
import buggy from '@/modules/buggy/module';
import { createEntry as calendarCreate, deleteEntry as calendarDelete, updateEntry as calendarUpdate } from '@/modules/calendar/api';
import calendar from '@/modules/calendar/module';
import { joinEntry as eventJoin, leaveEntry as eventLeave, teamJoinEntry } from '@/modules/event/api';
import { capacityEntry, createEntry as eventCreate, deleteEntry as eventDelete, updateEntry as eventUpdate } from '@/modules/event/manage/api';
import event from '@/modules/event/module';
import { createEntry as passCreate, deleteEntry as passDelete, onBehalfEntry, updateEntry as passUpdate } from '@/modules/exit_pass/api';
import { approveEntry, rejectEntry, securityApproveEntry, securityRejectEntry } from '@/modules/exit_pass/flow/api';
import exitPass from '@/modules/exit_pass/module';
import { CREATE_PATH as GATE_CREATE, approvePath, rejectPath } from '@/modules/gate_pass/api';
import gatePass from '@/modules/gate_pass/module';
import { commentAddEntry, commentRemoveEntry, createEntry as taskCreate, deleteEntry as taskDelete, statusEntry, updateEntry as taskUpdate } from '@/modules/task/api';
import task from '@/modules/task/module';
import { joinEntry as tripJoin, leaveEntry as tripLeave } from '@/modules/trip/api';
import {
  createEntry as tripCreate,
  deleteEntry as tripDelete,
  departedEntry,
  guestAddEntry,
  guestRemoveEntry,
  participantAddEntry,
  returnedEntry,
  rollCallEntry,
  staffRemoveEntry,
  updateEntry as tripUpdate,
} from '@/modules/trip/manage/api';
import trip from '@/modules/trip/module';

import { PLAN_FILE, planSectionThree } from './kit';

const MANIFESTS: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];
const registry = createRegistry(MANIFESTS, { strict: true });

// ---------------------------------------------------------------------------------------------------------
// The endpoints of the plan: "METHOD[, METHOD] `path`" in the tables of section 3
// ---------------------------------------------------------------------------------------------------------

const METHODS = 'GET|POST|PUT|PATCH|DELETE';
const CALL = new RegExp(`((?:${METHODS})(?:,\\s*(?:${METHODS}))*)\\s+\`([^\`]+)\``, 'g');

interface Endpoint {
  method: string;
  /** Segments, with `:p` for a `{param}`. */
  segments: string[];
}

const PREFIXES = ['exit-passes', 'gate-passes', 'trips', 'events', 'activities', 'tasks', 'buggy-requests', 'calendar'];

function planEndpoints(): Endpoint[] {
  const found: Endpoint[] = [];
  for (const line of planSectionThree().split('\n')) {
    if (!line.startsWith('|')) continue;
    for (const match of line.matchAll(CALL)) {
      const path = match[2].split('?')[0].replace(/^\//, '');
      if (!PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) continue;
      const segments = path.split('/').map((part) => (/^\{.+\}$/.test(part) ? ':p' : part));
      for (const method of match[1].split(',').map((part) => part.trim())) found.push({ method, segments });
    }
  }
  return found;
}

const ENDPOINTS = planEndpoints();

const isEndpoint = (method: string, path: string): boolean => {
  const segments = path.split('?')[0].replace(/^\//, '').split('/');
  return ENDPOINTS.some(
    (endpoint) =>
      endpoint.method === method &&
      endpoint.segments.length === segments.length &&
      endpoint.segments.every((part, i) => part === ':p' || part === segments[i]),
  );
};

describe('the endpoint tables of wave-B.md', () => {
  it('are read from the plan (the parse found them)', () => {
    expect(fs.existsSync(PLAN_FILE)).toBe(true);
    expect(ENDPOINTS.length).toBeGreaterThanOrEqual(90);
    for (const prefix of PREFIXES) expect(ENDPOINTS.some((endpoint) => endpoint.segments[0] === prefix)).toBe(true);
    expect(isEndpoint('POST', '/exit-passes/12/approve')).toBe(true);
    expect(isEndpoint('DELETE', '/trips/4/participants/staff/TEST0011')).toBe(true);
    expect(isEndpoint('GET', '/exit-passes/12/approve')).toBe(false);
    expect(isEndpoint('POST', '/exit-passes/12/dance')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------
// The writes of the modules
// ---------------------------------------------------------------------------------------------------------

const PASS_FIELDS = { departure_date: '2030-01-02', return_date: '2030-01-03', destination: 'Test Atoll', transfer_mode: 'Boat', leave_type: 'Annual Leave' };
/** Bodies are not judged here (the module tests do that); the builders only need something of the right shape. */
const any = <T,>(value: unknown) => value as T;
const TRIP = { name: 'Test Trip', departure_at: '2030-01-02T09:00:00+05:00', return_at: '2030-01-02T17:00:00+05:00', location: 'Test Sandbank', max_participants: 10, visibility: 'Public' };
const EVENT = { name: 'Test Event', starts_at: '2030-01-02T18:00:00+05:00', location: 'Test Hall', max_participants: 20, visibility: 'Public', mode: 'individual' };
const ACTIVITY = { title: 'Test Activity', date: '2030-01-02', is_all_day: false, track_attendance: false };
const ENTRY = { title: 'Test Date', description: 'A made-up date.', location: 'Test Hall', starts_at: '2030-01-02T10:00:00+05:00', ends_at: '2030-01-02T12:00:00+05:00', color: '#2A9D8F' };
const TASK = { title: 'Test Task', assign_to: 'TEST0011', start_date: '2030-01-02', due_date: '2030-01-05', priority: 'Normal', notes: '' };

const WRITES: [string, EnqueueInput | { module: string; kind: string; method: string; path: string }][] = [
  ['exit_pass create', passCreate(PASS_FIELDS)],
  ['exit_pass create for someone', passCreate(PASS_FIELDS, 'TEST0011')],
  ['exit_pass update', passUpdate(5, { destination: 'Test Reef' })],
  ['exit_pass delete', passDelete(5)],
  ['exit_pass on behalf', onBehalfEntry(['TEST0011', 'TEST0012'], PASS_FIELDS)],
  ['exit_pass approve', approveEntry(5)],
  ['exit_pass reject', rejectEntry(5, 'Short-staffed')],
  ['exit_pass security approve', securityApproveEntry(5)],
  ['exit_pass security reject', securityRejectEntry(5, 'Wrong person')],
  ['gate_pass create', { module: 'gate_pass', kind: 'create', method: 'POST', path: GATE_CREATE }],
  ['gate_pass approve', { module: 'gate_pass', kind: 'approve', method: 'POST', path: approvePath(5) }],
  ['gate_pass reject', { module: 'gate_pass', kind: 'reject', method: 'POST', path: rejectPath(5) }],
  ['trip join', tripJoin(5)],
  ['trip leave', tripLeave(5)],
  ['trip create', tripCreate(any(TRIP))],
  ['trip update', tripUpdate(5, any(TRIP))],
  ['trip delete', tripDelete(5)],
  ['trip add a person', participantAddEntry(5, 'TEST0011')],
  ['trip remove a person', staffRemoveEntry(5, 'TEST0011')],
  ['trip remove a guest', guestRemoveEntry(5, 3)],
  ['trip add a guest', guestAddEntry(5, { name: 'Test Guest', organization: 'Test Org' })],
  ['trip roll call', rollCallEntry(5, any({ mode: 'depart', staff: [], third_party: [] }))],
  ['trip departed', departedEntry(5)],
  ['trip returned', returnedEntry(5)],
  ['event join', eventJoin(5)],
  ['event leave', eventLeave(5)],
  ['event team join', teamJoinEntry(5, 2)],
  ['event create', eventCreate(any(EVENT))],
  ['event update', eventUpdate(5, any(EVENT))],
  ['event delete', eventDelete(5)],
  ['event capacity', capacityEntry(5, 30)],
  ['activity create', activityCreate(any(ACTIVITY))],
  ['activity update', activityUpdate(5, any(ACTIVITY))],
  ['activity delete', activityDelete(5)],
  ['activity move', moveEntry(5, { start: '2030-01-02T09:00:00+05:00', all_day: false })],
  ['activity attendance add', addEntry(5, 7)],
  ['activity attendance remove', removeEntry(5, 9)],
  ['task create', taskCreate(any(TASK))],
  ['task update', taskUpdate(5, { title: 'Test Task' })],
  ['task status', statusEntry(5, 'Pending')],
  ['task delete', taskDelete(5)],
  ['task comment add', commentAddEntry(5, 'A made-up comment')],
  ['task comment remove', commentRemoveEntry(5, 3)],
  ['buggy create', buggyCreate({ reason: 'Test reason', priority: 'low' })],
  ['buggy cancel', cancelEntry(5)],
  ['buggy update', buggyUpdate(5, { status: 'assigned' })],
  ['calendar create', calendarCreate(any(ENTRY))],
  ['calendar update', calendarUpdate(5, { title: 'Test Date' })],
  ['calendar delete', calendarDelete(5)],
];

describe('every write the modules queue', () => {
  it.each(WRITES)('%s is an endpoint of the plan, and its kind has a handler in the manifest', (_name, entry) => {
    expect({ call: `${entry.method} ${entry.path}`, inPlan: isEndpoint(entry.method, entry.path) }).toEqual({ call: `${entry.method} ${entry.path}`, inPlan: true });
    expect({ module: entry.module, kind: entry.kind, handler: registry.outboxHandler(entry.module, entry.kind) !== undefined }).toEqual({ module: entry.module, kind: entry.kind, handler: true });
  });

  it('covers every outbox kind the manifests declare (no handler without a write that reaches it)', () => {
    const covered = new Set(WRITES.map(([, entry]) => `${entry.module}:${entry.kind}`));
    const declared = MANIFESTS.flatMap((manifest) => Object.keys(manifest.outbox ?? {}).map((kind) => `${manifest.id}:${kind}`));
    expect(declared.filter((key) => !covered.has(key))).toEqual([]);
  });
});
