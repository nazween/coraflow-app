/**
 * What the portal sends the approver, checked with zod before a screen sees it (wave A plan 3.5, A-BE-51). The schemas accept
 * more than they need (an extra key from a newer server is ignored) and are strict only about the fields a screen cannot draw
 * without.
 *
 * The staff WiFi codes list is parsed without its `code` key on purpose: zod drops what a schema does not name, so a person's
 * plain code never gets into the app's picture of the list. The code of the one person the approver opens is read by
 * `userStateSchema`, and by nothing else.
 */
import { z } from 'zod';

const text = z.string().nullable().optional();

export const personSchema = z.object({
  id: z.number(),
  staff_id: z.string(),
  name: z.string(),
  avatar_url: text,
  department: text,
});

/** GET /wifi/device-requests: one row. */
export const requestRowSchema = z.object({
  id: z.number(),
  person: personSchema,
  current_limit: z.number(),
  requested_limit: z.number(),
  reason: z.string(),
  status: z.string(),
  created_at: text,
  reviewed_at: text,
});

/** POST /wifi/device-requests/{id}/approve and /reject: 200 {id, status}. */
export const decisionAnswerSchema = z.object({ id: z.number(), status: z.string() });

/** GET /wifi/admin/codes: one row. `code` is not named, so it is not kept. */
export const codeRowSchema = z.object({
  id: z.number(),
  person: personSchema,
  device_limit: z.number(),
  mac_lock: z.boolean(),
  devices_online: z.number(),
  status: z.string(),
  last_rotated_at: text,
});

/** GET /wifi/admin/users/{staffId}: the state of one person's code. A person with no row answers `exists: false` and nulls. */
export const userStateSchema = z.object({
  id: z.number().nullable().optional(),
  exists: z.boolean(),
  code: text,
  device_limit: z.number().nullable().optional(),
  devices_online: z.number().nullable().optional(),
  mac_lock: z.boolean().nullable().optional(),
  status: text,
  error: text,
  last_rotated_at: text,
});

/** POST /wifi/admin/codes/{id}/reset: 202 {id, status}. */
export const codeResetAnswerSchema = z.object({ id: z.number().optional(), status: z.string().optional() });

/** POST /wifi/admin/codes/{id}/mac-lock: 202 {id, status, mac_lock}. */
export const macLockAnswerSchema = z.object({
  id: z.number().optional(),
  status: z.string().optional(),
  mac_lock: z.boolean().optional(),
});
