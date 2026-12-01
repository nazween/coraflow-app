/**
 * Opens the runner through the test harness against the audit stand-in gateway, with the actions the runner uses: the access
 * check, the file upload, `get_inspection`, `save_answers` and `complete_inspection`. Tests only: the app never imports it.
 *
 *   const run = await openRunner({ offline: true });
 *   run.order        // the writes as the stand-in gateway received them, in order
 */
import React from 'react';

import { created, ok, reply, type FakeReply, type Handler } from '@/testing';
import { DRAFT_PREFIX } from '@/features/opskit';
import { setNetMonitor } from '@/lib/net';
import { kv } from '@/lib/storage';

import { openScreen, type OpenOptions, type Opened, INSPECTOR_CAPS } from '../../core/testing/open';
import { TEST_META, type Row } from '../../core/testing/portal';
import { parseInspection } from '../../schemas';
import { inspectionKey } from '../api';
import { draftKey } from '../draft';
import { ReportScreen } from '../screens/ReportScreen';
import { RunnerScreen } from '../screens/RunnerScreen';
import { INSPECTION_ID, rawCompletedInspection, rawRunnerInspection } from './fixtures';

/** The address the stand-in gives an uploaded photo, and the id of its row. */
export const UPLOADED_URL = 'https://portal.example.test/audit/photos/inspections/photo.jpg';
export const UPLOADED_PHOTO_ID = 900;

export interface OpenRunnerOptions {
  /** What the access route answers: whether this person may change the inspection. Default true. */
  editable?: boolean;
  offline?: boolean;
  caps?: string[];
  /** Changes the inspection (`rawRunnerInspection`). */
  over?: Row;
  /** Answers a test decides itself, by `read:<action>` or `write:<action>`; they replace the stand-in's. */
  overrides?: Record<string, FakeReply | Handler>;
  /** Answers the access route itself (a 404, a held answer). */
  access?: Handler;
  /** Answers the photo upload itself (a refusal); the upload is still counted in `order` and `forms`. */
  upload?: Handler;
  /** Offline, the phone never opened the inspection: nothing is kept for it. */
  nothingKept?: boolean;
  beforeShow?: OpenOptions['beforeShow'];
}

export interface OpenedRunner extends Opened {
  row: Row;
  /** The writes the stand-in gateway received, in order: `save_answers`, `upload`, `complete_inspection`. */
  order: string[];
  /** The multipart form of each upload the stand-in received, in order. */
  forms: (FormData | null)[];
}

export async function openRunner(options: OpenRunnerOptions = {}): Promise<OpenedRunner> {
  const order: string[] = [];
  const forms: (FormData | null)[] = [];
  const row = rawRunnerInspection(options.over);
  const opened = await openScreen(<RunnerScreen inspectionId={INSPECTION_ID} />, {
    caps: options.caps ?? INSPECTOR_CAPS,
    offline: options.offline,
    beforeShow: async (app) => {
      // The runner reads the connection through the Wave A kit (`@/lib/net`), whose own monitor is not the one the shell
      // uses: it gets the harness's fake, so "offline" is what the test says.
      setNetMonitor(app.net.monitor);
      // The storage is emptied after each test, but not awaited: the draft saved as the screen of the test before went away
      // can land after that. It is dropped here, right before the screen is shown, so no test starts with another's answers.
      await new Promise((resolve) => setTimeout(resolve, 100));
      await kv.remove(DRAFT_PREFIX + draftKey(INSPECTION_ID));
      // A phone that is offline has the inspection from when it was online: nothing can be read now.
      if (options.offline && !options.nothingKept) app.client.setQueryData(inspectionKey(INSPECTION_ID), { data: parseInspection(row), meta: TEST_META });
      await options.beforeShow?.(app);
    },
    portal: {
      inspections: [row],
      overrides: {
        'read:get_inspection': () => ok({ inspection: row }, TEST_META),
        'write:save_answers': (request) => {
          order.push('save_answers');
          const answers = Array.isArray((request.body as { answers?: unknown }).answers) ? ((request.body as { answers: { question_id: number }[] }).answers ?? []) : [];
          return ok({ saved: answers.map((answer) => answer.question_id), rejected: [] }, TEST_META);
        },
        'write:complete_inspection': () => {
          order.push('complete_inspection');
          return ok({ score: '88.00' }, TEST_META);
        },
        ...options.overrides,
      },
    },
    customize: (server) => {
      server.get('/audit/inspections/:id/access', options.access ?? (() => ok({ editable: options.editable ?? true })));
      server.post(
        '/audit/upload',
        (request, server) => {
          order.push('upload');
          forms.push(request.form);
          return options.upload ? options.upload(request, server) : created({ url: UPLOADED_URL, photo_id: UPLOADED_PHOTO_ID }, TEST_META);
        },
        { idempotency: 'required' },
      );
    },
  });
  return { ...opened, row, order, forms };
}

/** The e-mail template the website would offer for the inspection's template: who gets the report, with which subject and text. */
export const EMAIL_TEMPLATES: Row[] = [
  {
    id: 3,
    template_id: 1,
    name: 'Weekly',
    recipients: 'quality@example.test, manager@example.test',
    subject: '{inspection_title} for {date}',
    body: 'Score {score}. Done by {inspector_name} at {location}.',
  },
];

/** What `inspection_report_status` answers: building, then sent. */
export const REPORT_BUILDING = { status: 'processing', stage: 'pdf', percent: 40, message: 'Building the PDF', sent_to: 2 } as const;
export const REPORT_SENT = { status: 'done', stage: 'done', percent: 100, message: 'Report sent', sent_to: 2 } as const;

export interface OpenReportOptions {
  /** Changes the inspection (`rawCompletedInspection`). */
  over?: Row;
  offline?: boolean;
  caps?: string[];
  overrides?: Record<string, FakeReply | Handler>;
  /** How the PDF route answers. Default: a small PDF. */
  pdf?: Handler;
  /** Offline, the phone never opened the report: nothing is kept for it. */
  nothingKept?: boolean;
  beforeShow?: OpenOptions['beforeShow'];
}

export interface OpenedReport extends Opened {
  row: Row;
  /** The bodies of the `send_inspection_report` requests the stand-in received. */
  sends: unknown[];
  /** How many times the sending's progress was read. */
  statusReads: () => number;
}

export async function openReport(options: OpenReportOptions = {}): Promise<OpenedReport> {
  const row = rawCompletedInspection(options.over);
  const sends: unknown[] = [];
  let statusReads = 0;
  const opened = await openScreen(<ReportScreen inspectionId={INSPECTION_ID} />, {
    caps: options.caps ?? INSPECTOR_CAPS,
    offline: options.offline,
    beforeShow: async (app) => {
      setNetMonitor(app.net.monitor);
      // A phone that is offline has the report from when it was online: nothing can be read now.
      if (options.offline && !options.nothingKept) app.client.setQueryData(inspectionKey(INSPECTION_ID), { data: parseInspection(row), meta: TEST_META });
      await options.beforeShow?.(app);
    },
    portal: {
      overrides: {
        'read:get_inspection': () => ok({ inspection: row }, TEST_META),
        'read:get_email_templates': () => ok({ templates: EMAIL_TEMPLATES }, TEST_META),
        'write:send_inspection_report': (request) => {
          sends.push(request.body);
          return ok({ token: 'tok-1', sent_to: 2 }, TEST_META);
        },
        'read:inspection_report_status': () => {
          statusReads += 1;
          return ok({ state: statusReads === 1 ? REPORT_BUILDING : REPORT_SENT }, TEST_META);
        },
        ...options.overrides,
      },
    },
    customize: (server) => {
      server.get('/audit/inspections/:id/pdf', options.pdf ?? (() => reply(200, '%PDF-1.4 test', { 'content-type': 'application/pdf' })));
    },
  });
  return { ...opened, row, sends, statusReads: () => statusReads };
}
