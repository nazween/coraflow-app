/**
 * The Employee ID rules of the website's sign-in page (portal: resources/views/auth/login.blade.php, the functions
 * `stripEmployeeId`, `normaliseEmployeeId` and `combineEmployeeId`), ported line for line so that the app builds the
 * same ID the website does.
 *
 * The page shows the ID as a prefix chip and a number: CCM, TGI or TP with digits, or "Other ID" with letters only (the
 * shared accounts such as the gate phone's). What is sent is the two joined: `CCM` + `9001` is `CCM9001`; under Other ID it
 * is the letters as typed. Nothing is upper-cased here: the server finds an account without regard to case.
 */

/** The prefixes of the chip. "Other" is shown to people as "Other ID". */
export const ID_PREFIXES = ['CCM', 'TGI', 'TP', 'Other'] as const;
export type IdPrefix = (typeof ID_PREFIXES)[number];

/** What the chip shows when nothing else is known (the website's default). */
export const DEFAULT_PREFIX: IdPrefix = 'CCM';

/** The rows of the prefix menu, in the website's order: the three company prefixes, a divider, then Other ID. */
export const PREFIX_MENU: readonly { value: IdPrefix; label: string }[] = [
  { value: 'CCM', label: 'CCM' },
  { value: 'TGI', label: 'TGI' },
  { value: 'TP', label: 'TP' },
  { value: 'Other', label: 'Other ID' },
];

/** The longest number the field takes; the server's whole limit is 50 characters (StaffLookup::MAX_LENGTH). */
export const EMPLOYEE_NUMBER_MAX_LENGTH = 40;

export interface EmployeeIdParts {
  prefix: IdPrefix;
  /** The digits (or, under Other ID, the letters) in the number field. */
  value: string;
}

export function isIdPrefix(value: unknown): value is IdPrefix {
  return typeof value === 'string' && (ID_PREFIXES as readonly string[]).includes(value);
}

/**
 * Only what this mode allows: digits under a prefix; letters and digits under Other ID.
 *
 * The website takes letters only under Other ID. The app also takes digits there, so that the dedicated test accounts
 * (TEST0001 style, owner's gate record of 2026-11-23) can sign in on TestFlight; shared accounts such as `sysadmin` work
 * as before.
 */
export function stripEmployeeId(value: string | null | undefined, prefix: IdPrefix): string {
  const text = value === null || value === undefined ? '' : String(value);
  return text.replace(prefix === 'Other' ? /[^a-z0-9]/gi : /\D/g, '');
}

/**
 * Decides what the Employee ID field holds after a change.
 *  - A whole ID such as `tgi9002`, pasted or filled in by a password manager, sets the prefix.
 *  - A whole word of four letters or more (a shared account such as `sysadmin`), filled in at once, switches to Other ID.
 *  - Anything else is stripped to what the current mode allows: letters typed one at a time under a prefix never reach four.
 */
export function normaliseEmployeeId(value: string | null | undefined, prefix: IdPrefix): EmployeeIdParts {
  const raw = value === null || value === undefined ? '' : String(value);

  const whole = raw.match(/^\s*(ccm|tgi|tp)[\s-]*(\d+)\s*$/i);
  if (whole) return { prefix: whole[1].toUpperCase() as IdPrefix, value: whole[2] };

  // Four letters or more, optionally followed by digits: a shared account (`sysadmin`) or a test account (`TEST0004`).
  const letters = raw.match(/^\s*([a-z]{4,}\d*)\s*$/i);
  if (letters) return { prefix: 'Other', value: letters[1] };

  return { prefix, value: stripEmployeeId(raw, prefix) };
}

/** The one employee ID the form sends: empty while the number is empty, the letters alone under Other ID, else prefix + number. */
export function combineEmployeeId(prefix: IdPrefix, value: string): string {
  if (value === '') return '';
  if (prefix !== 'Other') return prefix + value;
  // A test-style ID (letters, then digits: `test0004`) goes in capitals, as the earlier sign-in sent every ID;
  // a shared account in letters only (`sysadmin`) goes as typed, as the website sends it.
  return /^[a-z]+\d+$/i.test(value) ? value.toUpperCase() : value;
}

/**
 * A staff ID the phone remembered (for example `CCM9001` or `sysadmin`) as the prefix and number to start the form with.
 * An ID the page cannot show as it is (anything other than CCM, TGI or TP plus digits, or letters only: `XY12`, `CCM-12`)
 * starts the form empty rather than as a different ID (the website would show `XY12` as CCM12; the app does not).
 */
export function splitStaffId(id: string | null | undefined): EmployeeIdParts {
  const raw = (id ?? '').trim();
  const parts = normaliseEmployeeId(raw, DEFAULT_PREFIX);
  if (combineEmployeeId(parts.prefix, parts.value).toLowerCase() !== raw.toLowerCase()) {
    return { prefix: DEFAULT_PREFIX, value: '' };
  }
  return parts;
}

/** What the chip says: the prefix itself, with "Other" kept short as the website does. */
export function prefixLabel(prefix: IdPrefix): string {
  return PREFIX_MENU.find((entry) => entry.value === prefix)?.label ?? prefix;
}
