/**
 * The words of the City Ledger screens that more than one file uses, or that the owner may still change. Everything else is a
 * plain English sentence in its component. The copy always says "your limit", never "credit": the limit is the person's OWN alert
 * limit, not a credit line.
 */
import type { NotifyMethod } from './types';

/**
 * The line under the "Alert me" switch of the limit sheet. The mockup's "At 80% and when I pass the limit" waits for the owner's
 * answer on whether a message is also sent at 80%; until then the sheet promises only what the portal does today. One constant, so
 * either answer is a one-line change.
 */
export const LIMIT_ALERT_HELPER = 'When I pass the limit';

/**
 * Which pane `/m/city_ledger` opens on for a ledger administrator: "all" (the mockup and the plan: "When role=admin the screen opens
 * on All staff") or "mine". `/m/city_ledger/admin` always opens All staff. One constant, so either answer is a one-line change.
 */
export const ADMIN_OPENS_ON: 'mine' | 'all' = 'all';

/** The one line that stands in for the gauge when no limit is set (acceptance: "your limit", never "credit"). */
export const NO_LIMIT_LINE = 'Set a limit to get a warning before you pass it';

/** The words on the button of that line and on the nav bar. */
export const LIMIT_BUTTON = 'Limit';

/** The footer of the person's ledger. */
export const PERIOD_FOOTER = 'Periods run from the 21st to the 20th.';

/** What the limit sheet says it does. */
export const LIMIT_SHEET_TITLE = 'Limit alerts';
export const LIMIT_SHEET_SUBTITLE = 'Get a message when your spending reaches your limit.';
export const LIMIT_SAVED = 'Limit saved';

/** The "Tell me by" chips, in the order of the mockup. */
export const METHOD_OPTIONS: readonly { value: NotifyMethod; label: string }[] = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
];

export const METHOD_HINT = 'Choose at least one way to reach you.';

/** The text of the offline banner: "Offline. Ledger as of 09:38". */
export function offlineTitle(asOf: string): string {
  return asOf === '' ? 'Offline. Ledger from memory' : `Offline. Ledger as of ${asOf}`;
}
export const OFFLINE_MESSAGE = 'Tap to try again';

/** The sentence of the empty states. */
export const NO_CHARGES_TITLE = 'No charges this period';
export const NO_CHARGES_MESSAGE = 'Anything you sign for at the Freedom Shop or an outlet shows up here.';
export const NO_STAFF_TITLE = 'No charges yet this period';
export const NO_STAFF_MESSAGE = 'Staff charges show up here as the outlets send them.';
