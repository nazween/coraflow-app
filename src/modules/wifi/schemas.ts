/**
 * What the portal sends for WiFi access, checked with zod before a screen sees it (wave A plan 3.5), and the form of the
 * request sheet. The schemas accept more than they need (an extra key from a newer server is ignored) and are strict only about
 * the few fields a screen cannot draw without.
 *
 * The code is secret. Nothing here logs it, and a failed parse never carries the answer: `api.ts` throws a plain error.
 */
import { z } from 'zod';

import { MAX_REASON_LENGTH, MIN_REASON_LENGTH } from './constants';

const text = z.string().nullable().optional();

export const deviceSchema = z.object({
  mac: text,
  mac_tail: text,
  name: text,
  since: text,
  signing_out: z.boolean().nullable().optional(),
});

const pendingRequestSchema = z.object({
  id: z.number(),
  requested_limit: z.number(),
  created_at: text,
});

/** GET /wifi. */
export const wifiAnswerSchema = z.object({
  has_code: z.boolean(),
  status: z.string(),
  code: text,
  code_parts: z.array(z.string()).nullable().optional(),
  rotated_at: text,
  error: text,
  device_limit: z.number(),
  max_devices: z.number(),
  devices: z.array(deviceSchema),
  devices_used: z.number().optional(),
  slots_free: z.number().optional(),
  last_sync: text,
  resets: z.object({
    limit: z.number(),
    left: z.number(),
    retry_after: z.number().nullable().optional(),
  }),
  device_request: z.object({
    pending: pendingRequestSchema.nullable().optional(),
    can_request: z.boolean(),
    at_maximum: z.boolean(),
  }),
  is_approver: z.boolean().optional(),
  pending_requests: z.number().optional(),
});
export type WifiAnswer = z.infer<typeof wifiAnswerSchema>;

/** POST /wifi/reset: 202 {status: "pending_sync"}. */
export const resetAnswerSchema = z.object({ status: z.string().optional() });

/** POST /wifi/device-requests: 201 {id, requested_limit, status, created_at}. */
export const requestAnswerSchema = z.object({
  id: z.number(),
  requested_limit: z.number(),
  status: z.string().optional(),
  created_at: text,
});
export type RequestAnswer = z.infer<typeof requestAnswerSchema>;

export const MESSAGE_REASON_SHORT = `Write at least ${MIN_REASON_LENGTH} characters.`;
export const MESSAGE_REASON_LONG = `Keep it under ${MAX_REASON_LENGTH} characters.`;

/** The request sheet: why the person needs another device, 5 to 500 characters once trimmed (the website's rule). */
export const requestFormSchema = z.object({
  reason: z.string().trim().min(MIN_REASON_LENGTH, MESSAGE_REASON_SHORT).max(MAX_REASON_LENGTH, MESSAGE_REASON_LONG),
});
export type RequestFormValues = z.infer<typeof requestFormSchema>;

/** The code as the app keeps it on a personal phone (the secure store). Checked when it is read back. */
export const savedCodeSchema = z.object({
  v: z.literal(1),
  code: z.string().min(1),
  parts: z.array(z.string()),
  rotatedAt: z.string().nullable(),
  savedAt: z.number(),
});
export type SavedCodeRecord = z.infer<typeof savedCodeSchema>;
