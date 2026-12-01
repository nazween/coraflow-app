/**
 * The local draft of the template builder (task C-APP-AUD-04, acceptance 3 and 5): the editing state, the copy it was clean at, and
 * the save that is not settled yet, if any.
 *
 * The draft is what the kit's `useDraft` keeps on the phone under "draft.audit:template:<id>": the state, and `baseline`, the state as it
 * was when the server last gave it (the template was opened) or took it (it was saved). The two differ when there is work that was not
 * saved yet. `sent` (see `SentSave`) is set from the moment a save goes out until the server's copy has been read back. Pure: no React.
 */
import { type BuilderQuestion, type BuilderSection, type BuilderState, type QuestionLogic, type QuestionType } from './types';

/**
 * A save that went out and is not settled yet. It is written with the draft, so it is still there when the screen is opened again.
 */
export interface SentSave {
  /** The state that was sent, as `fingerprint` writes it. */
  state: string;
  /** The Idempotency-Key the save went out with. */
  key: string;
}

export interface BuilderDraft {
  state: BuilderState;
  /** The state as JSON when the server last gave it or took it. */
  baseline: string;
  /**
   * The save that is not settled, if any. It is set when a save goes out, and it stays after an answer that does not say whether the
   * server wrote (a lost answer, a server error) and after a save the server took, until the template has been read back and the ids
   * the server gave to new rows are in the state. While it is set nothing is sent again: a section or a question that went out as new
   * may be on the server already, and sending it as new again would put a second copy there.
   */
  sent?: SentSave | null;
}

/** A state as one text, to compare two of them. */
export function fingerprint(state: BuilderState): string {
  return JSON.stringify(state);
}

/** The draft of a state that is saved: nothing to do until it changes. */
export function draftOf(state: BuilderState): BuilderDraft {
  return { state, baseline: fingerprint(state) };
}

/** True when the state is not the one the server last gave or took. */
export function isDirty(draft: BuilderDraft): boolean {
  return fingerprint(draft.state) !== draft.baseline;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** A stored weight. JSON has no NaN, so a weight the field could not take comes back as null and must still stop a save. */
function reviveWeight(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value === null) return Number.NaN;
  return 1;
}

function options(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** A stored question when it is one; null for anything else. */
function reviveQuestion(value: unknown): BuilderQuestion | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  // A type the app does not know (one the website adds later) is kept, as `toBuilderState` keeps it: dropping the question here would
  // delete it on the server with the next save, because the payload is the whole template.
  if (typeof row.key !== 'string' || row.key === '' || typeof row.type !== 'string' || row.type === '' || typeof row.label !== 'string') return null;
  const logic = options(row.logic);
  const revivedLogic: QuestionLogic | null =
    logic === null
      ? null
      : {
          ...logic,
          enabled: Boolean(logic.enabled),
          condition: logic.condition === 'any' ? 'any' : 'all',
          rules: Array.isArray(logic.rules) ? logic.rules.filter((rule) => typeof rule === 'object' && rule !== null) : [],
        };
  return {
    key: row.key,
    id: typeof row.id === 'number' && Number.isInteger(row.id) && row.id >= 1 ? row.id : null,
    type: row.type as QuestionType,
    label: row.label,
    required: row.required === true,
    scoring_weight: reviveWeight(row.scoring_weight),
    auto_fail: row.auto_fail === true,
    logic: revivedLogic,
    options: options(row.options),
  };
}

function reviveSection(value: unknown): BuilderSection | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.key !== 'string' || row.key === '' || !Array.isArray(row.questions)) return null;
  const questions = row.questions.map(reviveQuestion).filter((question): question is BuilderQuestion => question !== null);
  return {
    key: row.key,
    id: typeof row.id === 'number' && Number.isInteger(row.id) && row.id >= 1 ? row.id : null,
    name: text(row.name),
    repeat_enabled: row.repeat_enabled === true,
    questions,
  };
}

/** A stored state when it has the shape of one (a row that is not is left out); null when it is not a state at all. */
export function reviveState(value: unknown): BuilderState | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!Array.isArray(row.sections)) return null;
  const sections = row.sections.map(reviveSection).filter((section): section is BuilderSection => section !== null);
  return {
    id: typeof row.id === 'number' && Number.isInteger(row.id) && row.id >= 1 ? row.id : null,
    name: text(row.name),
    description: text(row.description),
    category: text(row.category),
    icon_color: text(row.icon_color),
    sections,
  };
}

/**
 * What `useDraft` read from the phone, as a draft. A stored value that is not one (an older shape, a broken write) gives null, and the
 * screen then starts from the server's template.
 */
export function reviveDraft(value: unknown): BuilderDraft | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const state = reviveState(row.state);
  if (state === null) return null;
  const baseline = typeof row.baseline === 'string' ? row.baseline : fingerprint(state);
  // A draft without a marker has no `sent` key at all, as `draftOf` makes one.
  const sent = reviveSent(row.sent);
  return sent === null ? { state, baseline } : { state, baseline, sent };
}

/** The state `fingerprint` wrote; null for a text that is not one. */
export function reviveFingerprint(text: string): BuilderState | null {
  try {
    return reviveState(JSON.parse(text));
  } catch {
    return null;
  }
}

/** A stored marker of a save that is not settled; null when it is not one. */
function reviveSent(value: unknown): SentSave | null {
  const row = options(value);
  if (row === null || typeof row.key !== 'string' || typeof row.state !== 'string') return null;
  return { state: row.state, key: row.key };
}
