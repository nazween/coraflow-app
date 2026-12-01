/**
 * What the exit pass endpoints answer, checked with zod before a screen sees it, and the rules of the pass form.
 *
 * The answers are read tolerantly. A pass the app cannot make sense of (no id) is left out of a list instead of failing the whole
 * list; a stage the app does not know becomes `unknown`; missing `can` flags are "no". The form's own rules mirror the server's
 * (wave B plan 3.1): the departure is today or later (decision D9), the return is not before it, and the destination is up to 255
 * characters.
 */
import { z } from 'zod';

import type { Person } from '@/features/workflow';

import { DEFAULT_LEAVE_TYPES, DEFAULT_TRANSFER_MODES } from './choices';
import { PASS_STAGES, type Choice, type ExitPass, type OnBehalfResult, type PassCan, type PassForm, type PassStage } from './types';

const NO_CAN: PassCan = { edit: false, delete: false, approve: false, reject: false, security_approve: false, security_reject: false };

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);

const personSchema = z.object({
  id: z.number().nullable().catch(null),
  staff_id: text,
  name: text,
  department: optionalText,
  position: optionalText,
  avatar_url: optionalText,
});

const stepSchema = z.object({
  key: text,
  state: z.enum(['done', 'now', 'waiting', 'rejected']).catch('waiting'),
  by: optionalText,
});

const flag = z.boolean().catch(false);
const canSchema = z
  .object({
    edit: flag,
    delete: flag,
    approve: flag,
    reject: flag,
    security_approve: flag,
    security_reject: flag,
  })
  .catch(NO_CAN);

/** The people of the colleagues search. A row with no staff ID is left out: a person cannot be chosen without one. */
export function parsePeople(raw: unknown): Person[] {
  if (!Array.isArray(raw)) return [];
  const people: Person[] = [];
  for (const row of raw) {
    const parsed = personSchema.safeParse(row);
    if (parsed.success && parsed.data.staff_id !== '') people.push(parsed.data);
  }
  return people;
}

/** A stage the app knows, or `unknown`. */
export function normalizeStage(value: unknown): PassStage {
  return (PASS_STAGES as readonly unknown[]).includes(value) ? (value as PassStage) : 'unknown';
}

const passSchema = z.object({
  id: z.coerce.number().int().positive(),
  number: text,
  person: personSchema.catch({ id: null, staff_id: '', name: '', department: null, position: null, avatar_url: null }),
  created_by_name: optionalText,
  departure_date: text,
  return_date: text,
  destination: text,
  transfer_mode: text,
  leave_type: text,
  stage: z.unknown().transform(normalizeStage),
  steps: z.array(stepSchema).catch([]),
  reject_reason: optionalText,
  rejected_at_step: optionalText,
  qr_value: z.union([z.string(), z.number()]).transform(String).catch(''),
  can: canSchema,
  created_at: optionalText,
  updated_at: optionalText,
});

/** One pass from an answer, or null when it is not one. The QR text falls back to the id, which is what the server puts there. */
export function parsePass(raw: unknown): ExitPass | null {
  const parsed = passSchema.safeParse(raw);
  if (!parsed.success) return null;
  const pass = parsed.data;
  return { ...pass, qr_value: pass.qr_value !== '' ? pass.qr_value : String(pass.id) };
}

/** The passes of a list answer; a row that is not a pass is dropped. */
export function parsePasses(raw: unknown): ExitPass[] {
  if (!Array.isArray(raw)) return [];
  const passes: ExitPass[] = [];
  for (const row of raw) {
    const pass = parsePass(row);
    if (pass) passes.push(pass);
  }
  return passes;
}

const choiceSchema = z.object({ value: z.string().min(1), label: z.string().catch('') });

function choicesOf(raw: unknown, fallback: readonly Choice[]): Choice[] {
  if (!Array.isArray(raw)) return [...fallback];
  const choices: Choice[] = [];
  for (const row of raw) {
    const parsed = choiceSchema.safeParse(row);
    if (parsed.success) choices.push({ value: parsed.data.value, label: parsed.data.label || parsed.data.value });
  }
  return choices.length > 0 ? choices : [...fallback];
}

const ymdPattern = /^\d{4}-\d{2}-\d{2}$/;

/** `GET /exit-passes/form`. Missing lists become the six leave types and two transfer modes the portal has always had. */
export function parseForm(raw: unknown, fallbackToday: string): PassForm {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    leave_types: choicesOf(body.leave_types, DEFAULT_LEAVE_TYPES),
    transfer_modes: choicesOf(body.transfer_modes, DEFAULT_TRANSFER_MODES),
    open_pass: body.open_pass ? parsePass(body.open_pass) : null,
    can_create_for_others: body.can_create_for_others === true,
    today: typeof body.today === 'string' && ymdPattern.test(body.today) ? body.today : fallbackToday,
  };
}

const skippedSchema = z.object({ staff_id: text, reason: z.string().catch('failed') });

/** The answer of `POST /exit-passes/on-behalf`. */
export function parseOnBehalf(raw: unknown): OnBehalfResult {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const skipped: OnBehalfResult['skipped'] = [];
  if (Array.isArray(body.skipped)) {
    for (const row of body.skipped) {
      const parsed = skippedSchema.safeParse(row);
      if (parsed.success) skipped.push(parsed.data);
    }
  }
  return { created: parsePasses(body.created), skipped };
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

export const DESTINATION_MAX = 255;
/** The most people one on-behalf request may name. */
export const ON_BEHALF_MAX = 30;

export const MESSAGE_DEPARTURE_REQUIRED = 'Choose the day you leave.';
export const MESSAGE_DEPARTURE_PAST = "The day you leave can't be before today.";
export const MESSAGE_RETURN_REQUIRED = 'Choose the day you come back.';
export const MESSAGE_RETURN_BEFORE = "You can't come back before you leave.";
export const MESSAGE_DESTINATION_REQUIRED = 'Say where you are going.';
export const MESSAGE_DESTINATION_LONG = `Keep the destination to ${DESTINATION_MAX} characters or fewer.`;
export const MESSAGE_TRANSFER_REQUIRED = 'Choose how you are travelling.';
export const MESSAGE_LEAVE_REQUIRED = 'Choose the type of leave.';
export const MESSAGE_PEOPLE_REQUIRED = 'Choose at least one person.';
export const MESSAGE_PEOPLE_TOO_MANY = `You can ask for up to ${ON_BEHALF_MAX} people at once.`;

export interface PassFormRules {
  /** The resort's day, "YYYY-MM-DD". A departure before it is refused. */
  today: string;
  /**
   * The departure the pass already has (editing). The server compares only what is sent with today, so an unchanged departure is
   * not refused for being in the past.
   */
  originalDeparture?: string;
}

export interface PassFormValues {
  departure_date: string;
  return_date: string;
  destination: string;
  transfer_mode: string;
  leave_type: string;
}

/**
 * The rules of the five fields. Field names are the server's, so a 422 `fields` object lands on the same inputs. Texts are
 * trimmed before they are checked.
 */
export function makePassFormSchema(rules: PassFormRules) {
  return z
    .object({
      departure_date: z.string().trim().min(1, MESSAGE_DEPARTURE_REQUIRED).regex(ymdPattern, MESSAGE_DEPARTURE_REQUIRED),
      return_date: z.string().trim().min(1, MESSAGE_RETURN_REQUIRED).regex(ymdPattern, MESSAGE_RETURN_REQUIRED),
      destination: z.string().trim().min(1, MESSAGE_DESTINATION_REQUIRED).max(DESTINATION_MAX, MESSAGE_DESTINATION_LONG),
      transfer_mode: z.string().trim().min(1, MESSAGE_TRANSFER_REQUIRED),
      leave_type: z.string().trim().min(1, MESSAGE_LEAVE_REQUIRED),
    })
    .superRefine((values, ctx) => {
      const { departure_date: departure, return_date: back } = values;
      if (ymdPattern.test(departure) && departure < rules.today && departure !== rules.originalDeparture) {
        ctx.addIssue({ code: 'custom', path: ['departure_date'], message: MESSAGE_DEPARTURE_PAST });
      }
      if (ymdPattern.test(departure) && ymdPattern.test(back) && back < departure) {
        ctx.addIssue({ code: 'custom', path: ['return_date'], message: MESSAGE_RETURN_BEFORE });
      }
    });
}

/** What is wrong with the list of people of an on-behalf request, or null. */
export function peopleProblem(count: number): string | null {
  if (count < 1) return MESSAGE_PEOPLE_REQUIRED;
  if (count > ON_BEHALF_MAX) return MESSAGE_PEOPLE_TOO_MANY;
  return null;
}
