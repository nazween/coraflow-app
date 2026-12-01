/**
 * The template builder (`/m/audit/templates/new` and `/m/audit/templates/[id]`; parity rows AUD-12 and AUD-13; task C-APP-AUD-04).
 *
 * The screen the website's `template_builder` page is: the name, the category and the description, then every section with its
 * questions. A section can be added, renamed in place, moved (dragged by its grip, from its More actions menu, or with a screen reader's
 * own actions), copied and removed; a question is edited in a sheet with every type and setting the website offers
 * (`../components/QuestionSheet`).
 *
 * The work is kept in a local draft (the kit's `useDraft`), so leaving the screen or closing the app loses nothing. Save sends ONE
 * `save_template` payload, the website's own (`../builder/payload`). What happens then is the website's rule, and the screen says so
 * before anything is changed: `AuditController::saveTemplate` (lines 702-796) rewrites the template in place and adds 1 to its version.
 * It never makes a new version, and a published template stays published. The server reads a template's questions for every inspection,
 * a new one and one already in progress (lines 891-923), so a change reaches all of them at once.
 *
 * A person without `audit.templates` sees the same template as an outline that cannot be changed, and so does everybody once the template
 * was deleted (the website and `delete_template` only archive it, and `get_template` still answers it).
 *
 * A save is not over when its answer comes back. `save_template` is not one transaction on the server: it may have written the new rows
 * and then failed. So the draft keeps a marker of the save that went out (`BuilderDraft.sent`), the template is read again after every
 * answer that is not an outright refusal, and nothing more is sent until that copy has been looked at: it is what was sent (the new rows
 * have their ids now), it is what the draft started from (nothing was written), or it is another copy (the person is told and asked to
 * reload). That way a section or a question never goes out as new twice.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import Animated from 'react-native-reanimated';

import { useDraft } from '@/features/opskit';
import { isApiError, newIdempotencyKey } from '@/lib/api';
import { useCaps } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { invalidateForNotice, useApiQuery, type ApiFetched } from '@/lib/query';
import {
  ACTION_BAR_BOTTOM,
  ACTION_BAR_SIDE,
  ActionSheet,
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  FloatingActionBar,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  Sheet,
  Skeleton,
  SkeletonRow,
  TextArea,
  Text,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ActionSheetAction,
  type SheetProps,
} from '@/ui';

import type { AuditMeta } from '../../api';
import { StateFrame } from '../../core/components/StateFrame';
import { NO_ACCESS_MESSAGE, isForbiddenError, useGoBack } from '../../core/hooks';
import { TEMPLATES_ROUTE } from '../../core/routes';
import { auditKeys } from '../../keys';
import { fetchTemplate, saveTemplate, setTemplatePublished, templateNotice } from '../api';
import { draftOf, fingerprint, isDirty, reviveDraft, reviveFingerprint, type BuilderDraft } from '../builder/draft';
import {
  NAME_MESSAGE,
  adoptIds,
  buildSavePayload,
  refusalTargets,
  sameRows,
  sameTemplate,
  toBuilderState,
  validateTemplate,
  type RefusalTargets,
  type TemplateProblem,
} from '../builder/payload';
import {
  addQuestion,
  addSection,
  duplicateQuestion,
  duplicateSection,
  emptyTemplate,
  moveQuestionBy,
  moveQuestionTo,
  moveQuestionToSection,
  moveSectionTo,
  removeQuestion,
  removeSection,
  renameSection,
  sectionAt,
  setTemplateFields,
} from '../builder/reducer';
import { CATEGORY_MAX, TEMPLATE_NAME_MAX, UNTITLED_QUESTION, sectionStandIn, type BuilderState } from '../builder/types';
import { questionCount, type TemplateDetail } from '../schemas';
import { templateIdOf, templateRoute } from '../routes';
import { BuilderSections, type BuilderActions } from '../components/BuilderSections';
import { QuestionSheet } from '../components/QuestionSheet';

/** The floating bar's height before it has been measured. A wrapped label makes it taller; the caption sits in the scroll above the measured bar. */
const ACTION_BAR_HEIGHT = 70;
/** The kit bar's right button is 1.45 times the left one. The hidden measure uses the same ratio so the caption clears a wrapped label. */
const BAR_PRIMARY_FLEX = 1.45;

/** A save that the server took: the id it answered and the state that was sent. */
interface Saved {
  id: number;
  state: BuilderState;
}

/**
 * True for an answer that refuses the save before anything is written: every 4xx except a request that timed out. Any other answer (a
 * lost answer, a busy or broken server) may have written part or all of the template.
 */
function refusedOutright(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408;
}

export const SAVED_MESSAGE = 'Template saved';
export const PUBLISHED_MESSAGE = 'Template published';
export const UNPUBLISHED_MESSAGE = 'Template unpublished';
export const PUBLISH_FAILED_MESSAGE = "We couldn't publish that template. Try again.";
export const UNPUBLISH_FAILED_MESSAGE = "We couldn't unpublish that template. Try again.";
export const NOT_SAVED_YET = 'Not saved yet. Your changes stay on this phone until you save.';

export const PUBLISHED_TITLE = 'This template is published';
export const PUBLISHED_NOTE =
  'Saving changes it for everyone at once. New inspections and inspections already in progress then use these questions, and the version number goes up by one.';
export const DRAFT_TITLE = 'This template is a draft';
export const DRAFT_NOTE = 'Saving keeps it a draft. Publish it when inspections should start from it.';
export const NEW_TITLE = 'New template';
export const NEW_NOTE = 'Saving creates it as a draft. Publish it when inspections should start from it.';

export const RESTORED_TITLE = 'Unsaved changes on this phone';
export const RESTORED_NOTE = 'These changes were not saved yet. They stay here until you save them or throw them away.';
export const DISCARD_TITLE = 'Throw away your unsaved changes?';
export const DISCARD_MESSAGE = 'The template goes back to the last saved version.';

export const DIVERGED_TITLE = 'The server holds a different copy';
export const DIVERGED_MESSAGE = 'It may have saved only part of your changes, or someone else changed the template. Reload it to go on: what is on this phone is then thrown away.';
export const RELOAD_TITLE = 'Reload the template?';
export const RELOAD_MESSAGE = "The server's copy takes the place of what is on this phone. Your changes here are thrown away.";
export const CHECKING_TITLE = 'Checking the template';
export const CHECKING_MESSAGE = "The server's copy is being read back. Nothing else is sent until that is done.";
export const CHECK_FAILED_TITLE = "We couldn't read the template back";
export const CHECK_FAILED_MESSAGE = 'The save may have reached the server. Nothing else is sent until the template has been read again.';

export const ARCHIVED_TITLE = 'This template was deleted';
export const ARCHIVED_MESSAGE = 'It was deleted on the website or on another phone. It stays on the inspections that used it, and it can no longer be changed.';

export const REFUSED_TITLE = 'The server did not save this template';
export const PROBLEMS_TITLE = 'Not saved yet';

export const DELETE_SECTION_TITLE = 'Delete this section?';
export const DELETE_SECTION_MESSAGE = 'Its questions are deleted with it. This cannot be undone.';
export const DELETE_QUESTION_TITLE = 'Delete this question?';
export const DELETE_QUESTION_MESSAGE = 'Its type, its responses and its settings go with it. This cannot be undone.';

export const READ_ONLY_TITLE = 'Read only';
export const READ_ONLY_NOTE = "You can look at this template, but you don't have access to change it.";

const NO_TARGETS: RefusalTargets = { sections: [], questions: [] };

/** A move from a More actions menu: the selection tick of a reorder step, and the result said to a screen reader. */
function movedBy(move: () => void, words: string): void {
  move();
  void haptic('selection');
  AccessibilityInfo.announceForAccessibility(words);
}

/** The words of the problems banner: the first problem, and how many more are marked at their questions. */
function problemSummary(problems: readonly TemplateProblem[]): string {
  const first = problems[0]?.message ?? '';
  const more = problems.length - 1;
  if (more <= 0) return first;
  return `${first} ${more === 1 ? 'One more problem is' : `${String(more)} more problems are`} marked below.`;
}

export interface TemplateBuilderScreenProps {
  /** The id of the template to change (`[id]`); undefined for a new one. */
  id?: string;
}

type Menu =
  | { kind: 'section'; key: string; opener: SheetProps['opener'] }
  | { kind: 'question'; sectionKey: string; key: string; opener: SheetProps['opener'] }
  | null;

/** The question that is being moved to another section, and the control that asked for it. */
interface MoveTo {
  sectionKey: string;
  questionKey: string;
  opener: SheetProps['opener'];
}


export function TemplateBuilderScreen({ id: idText }: TemplateBuilderScreenProps) {
  const templateId = templateIdOf(idText);
  const isNew = idText === undefined;
  const { space } = useTheme();
  const client = useQueryClient();
  const router = useRouter();
  const goBack = useGoBack(TEMPLATES_ROUTE);
  const online = useIsOnline();
  const caps = useCaps();
  const access = caps.can('audit.access');
  const canEdit = access && caps.can('audit.templates');
  const { pending } = useOutbox('audit');
  const scrollRef = useRef<Animated.ScrollView>(null);

  // The draft on the phone: the state, the copy it was clean at, and the save that is not settled (if any). A stored value is checked before it is used.
  const blank = useMemo(() => draftOf(emptyTemplate()), []);
  const draftKey = idText ?? 'new';
  const store = useDraft<BuilderDraft>(`audit:template:${draftKey}`, blank);
  const current = useMemo(() => (store.restored ? (reviveDraft(store.draft) ?? blank) : store.draft), [store.draft, store.restored, blank]);
  const state = current.state;
  const dirty = isDirty(current);
  // The save that went out and whose copy the server holds has not been read back yet.
  const sent = current.sent ?? null;
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });

  // One Idempotency-Key for every attempt to send the same payload while the outcome of that attempt is unknown (a lost answer, a server
  // error on a new template). Once a save is settled (the server took it, refused it, or the read-back said what it holds) the key is
  // dropped: the server replays a final answer for 7 days, so the same key would only get the old answer again, and nothing written.
  const attempt = useRef({ mark: '', key: '' });
  const forgetAttempt = () => {
    attempt.current = { mark: '', key: '' };
  };
  // When the last save went out: an error of the template read after that is a read-back that failed.
  const sentTime = useRef(0);
  // How many times the template had been read when the last save went out: a copy read before it says nothing about that save.
  const sentAt = useRef(-1);
  // Whether the server answered the last save with its id, so it took it.
  const taken = useRef(false);

  // The saved template. A new one has nothing to read.
  const templateKey = auditKeys.template(templateId ?? 0);
  const query = useApiQuery<TemplateDetail, AuditMeta, ApiFetched<TemplateDetail, AuditMeta>>(
    templateKey,
    ({ signal }) => fetchTemplate(templateId ?? 0, signal),
    { enabled: access && !isNew && templateId !== null, select: (page) => page },
  );
  const saved = query.data?.data;
  // The hook result has no dataUpdateCount. The cache count moves only when a read is stored, in the same update as that copy.
  // dataUpdatedAt is read so a re-read that changes nothing still renders: the count is compared from this render.
  const readStamp = query.dataUpdatedAt;
  const readCount = client.getQueryState(templateKey)?.dataUpdateCount ?? 0;
  const published = saved?.is_published === true;
  // A deleted template is only archived on the website, so the server still answers it: it is shown as an outline that cannot be changed.
  const archived = saved?.is_archived === true;
  const editable = canEdit && !archived;
  const serverDraft = useMemo(() => (saved === undefined ? null : draftOf(toBuilderState(saved))), [saved]);

  const [busy, setBusy] = useState<'save' | 'publish' | null>(null);
  const [problems, setProblems] = useState<TemplateProblem[]>([]);
  const [refusal, setRefusal] = useState<{ message: string; targets: RefusalTargets } | null>(null);
  // Set when the copy the server answered after a save is neither what was sent nor what the draft started from.
  const [diverged, setDiverged] = useState(false);
  // Set when the re-read after a save failed, so Save stays blocked until a re-read works.
  const [checkFailed, setCheckFailed] = useState(false);
  const [barHeight, setBarHeight] = useState(ACTION_BAR_HEIGHT);
  const readFailed = useRef(false);
  const heldError = useRef<{ message: string; targets: RefusalTargets } | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const [moveTo, setMoveTo] = useState<MoveTo | null>(null);
  const [editing, setEditing] = useState<{ sectionKey: string; questionKey: string } | null>(null);
  const [editingOpener, setEditingOpener] = useState<SheetProps['opener']>(undefined);
  const [dragging, setDragging] = useState(false);

  // While a save is on its way, and until the server's copy has been read back after it, the form takes no touch and nothing more is sent.
  const awaiting = sent !== null;
  const inert = busy === 'save' || awaiting;

  const { ready, restored, setDraft } = store;

  // Whether the draft that was on the phone when the screen opened held work that was not saved. It is read once, before the server's copy
  // is adopted: the kit keeps a clean copy of every template that was opened too, and a later edit of that is not restored work.
  const [restoredWork, setRestoredWork] = useState(false);
  const noted = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || noted.current === draftKey) return;
    noted.current = draftKey;
    setRestoredWork(restored && isDirty(current));
  }, [ready, restored, current, draftKey]);

  // A new template has no copy on the server to read back. A marker left by a save that was cut short (the app was closed while the save
  // was on its way) only lends its key: the same payload goes out under the same key again, and the server answers as it did the first time.
  useEffect(() => {
    if (!ready || !isNew || sent === null) return;
    const sentState = reviveFingerprint(sent.state);
    if (sentState !== null) attempt.current = { mark: JSON.stringify(buildSavePayload(sentState)), key: sent.key };
    setDraft((previous) => ({ ...previous, sent: null }));
  }, [ready, isNew, sent, setDraft]);

  const toTop = () => scrollRef.current?.scrollTo?.({ y: 0, animated: true });

  // The server's template becomes the draft whenever the draft has nothing unsaved: when the screen opens without a stored draft, and
  // again after a save, when the server has given ids to the new sections and questions. A draft with unsaved work is never replaced.
  const adopted = useRef('');
  useEffect(() => {
    if (!ready || isNew || serverDraft === null) return;
    if (sent === null) {
      if (isDirty(current) || adopted.current === serverDraft.baseline) return;
      adopted.current = serverDraft.baseline;
      setDraft(serverDraft);
      return;
    }
    // A save is not settled: only a copy read after it went out says anything about it. A failed re-read says nothing.
    if (readFailed.current || readCount <= sentAt.current) return;
    const read = serverDraft.state;
    const sentState = reviveFingerprint(sent.state);
    const before = reviveFingerprint(current.baseline);
    const rowsAreThere = sentState !== null && sameRows(sentState, read);
    // The draft's rows with the ids the server gave to the rows that were sent.
    const withIds = rowsAreThere && sentState !== null ? adoptIds(current.state, sentState, read) : null;
    const settled = () => {
      heldError.current = null;
      attempt.current = { mark: '', key: '' };
      setCheckFailed(false);
      setDiverged(false);
    };
    if (rowsAreThere && sentState !== null && (taken.current || sameTemplate(sentState, read))) {
      // The server holds what was sent, so its rows are the draft's rows with their ids.
      const clean = adoptIds({ ...sentState, id: read.id }, sentState, read);
      if (clean !== null && withIds !== null) {
        if (fingerprint(current.state) === sent.state) {
          // Nothing was typed after the payload was built: the server's copy is the template, ids and all.
          adopted.current = serverDraft.baseline;
          setDraft(serverDraft);
        } else {
          // Text that arrived while the save was on its way stays, as work that is not saved yet.
          setDraft({ state: withIds, baseline: fingerprint(clean) });
        }
        settled();
        if (!taken.current) {
          // The save's own answer was lost or was an error, and the server took it all the same.
          setRefusal(null);
          toast({ message: SAVED_MESSAGE, tone: 'success' });
          void haptic('success');
        }
        return;
      }
    }
    if (before !== null && sameTemplate(before, read)) {
      // None of it reached the server: its copy is still the one this draft started from. A name-only edit has the same rows, so the
      // row shape alone cannot tell this apart from a save that landed.
      setDraft((previous) => ({ ...previous, sent: null }));
      const pending = heldError.current;
      settled();
      if (pending !== null) {
        setRefusal(pending);
        void haptic('error');
        toTop();
      }
      return;
    }
    if (withIds !== null && (before === null || !sameRows(before, read))) {
      // The rows that were sent are on the server, so their ids are known, but the rest of what was sent is not all there: the work
      // stays as not saved and can be sent again under these ids.
      setDraft((previous) => ({ ...previous, state: withIds, sent: null }));
      settled();
      setRefusal(null);
      return;
    }
    // Neither what was sent nor what the draft started from: the server holds another copy (part of the save, or somebody else's change).
    heldError.current = null;
    attempt.current = { mark: '', key: '' };
    setRefusal(null);
    setCheckFailed(false);
    setDiverged(true);
  }, [ready, isNew, serverDraft, current, sent, readCount, readStamp, setDraft]);

  // A read-back that failed after a save the server took: the same "We couldn't read the template back" with Try again as after a failed
  // save, instead of a "Checking" that waits for a read nobody asks for. Only an error of a read that ended after the save went out counts.
  const readError = query.isError && !query.isFetching;
  const errorAt = query.errorUpdatedAt;
  useEffect(() => {
    if (!awaiting || isNew || busy !== null || !readError) return;
    if (sentTime.current === 0 || errorAt < sentTime.current || readCount > sentAt.current) return;
    setCheckFailed(true);
  }, [awaiting, isNew, busy, readError, errorAt, readCount]);

  // While a row is held, the page does not scroll: the drag and the scroll would answer the same finger.
  useEffect(() => {
    scrollRef.current?.setNativeProps?.({ scrollEnabled: !dragging });
  }, [dragging]);

  /** One change of the state goes into the draft at once. */
  const change = useCallback(
    (update: (next: BuilderState) => BuilderState) => {
      setDraft((previous) => ({ ...previous, state: update(previous.state) }));
    },
    [setDraft],
  );

  /** Sends the whole template. Answers the id the server gave with the state that was sent, or null when it was not sent or refused. */
  const persist = async (): Promise<Saved | null> => {
    const next = latest.current;
    const found = validateTemplate(next);
    if (found.length > 0) {
      // The dispatcher checks nothing, and a template without a name is a server error: the app says it first.
      setProblems(found);
      setRefusal(null);
      void haptic('error');
      toTop();
      return null;
    }
    const payload = buildSavePayload(next);
    const mark = JSON.stringify(payload);
    if (attempt.current.mark !== mark) attempt.current = { mark, key: newIdempotencyKey() };
    sentAt.current = readCount;
    sentTime.current = Date.now();
    taken.current = false;
    readFailed.current = false;
    heldError.current = null;
    // From here on the draft remembers what went out: a row sent as new may be on the server after a lost answer, and must not be sent as new again.
    setDraft((previous) => ({ ...previous, sent: { state: fingerprint(next), key: attempt.current.key } }));
    setBusy('save');
    try {
      return { id: await saveTemplate(payload, attempt.current.key), state: next };
    } catch (error) {
      const api = isApiError(error) ? error : null;
      const message = isForbiddenError(error) ? NO_ACCESS_MESSAGE : errorSentence(api);
      const targets = refusalTargets(api?.fields, next);
      // A refusal comes before the server writes anything, so nothing needs to be read back, and the next Save is a new attempt with a
      // key of its own. A new template has no id to read back: after any other answer its key stays, so the same payload sent again gets
      // the server's first answer (the new id) instead of a second template.
      const refused = api !== null && refusedOutright(api.status);
      if (refused || isNew) {
        if (refused) forgetAttempt();
        setDraft((previous) => ({ ...previous, sent: null }));
        setRefusal({ message, targets });
        void haptic('error');
        toTop();
        return null;
      }
      // Any other answer may have written part of the template. Read it back before anything is sent again.
      heldError.current = { message, targets };
      const result = await query.refetch();
      readFailed.current = result.error != null;
      setCheckFailed(result.error != null);
      if (result.error != null) {
        setRefusal({ message, targets });
        void haptic('error');
        toTop();
      }
      return null;
    } finally {
      setBusy(null);
    }
  };

  const afterSave = ({ id, state: sentState }: Saved) => {
    void haptic('success');
    toast({ message: SAVED_MESSAGE, tone: 'success' });
    setRefusal(null);
    setProblems([]);
    setRestoredWork(false);
    heldError.current = null;
    taken.current = true;
    forgetAttempt();
    // The copy the draft is clean at is the state that was sent, not the state as it is now: text that arrived while the save was on its
    // way is not saved, and stays on this phone as work that is not saved yet.
    const clean: BuilderState = { ...sentState, id };
    setDraft((previous) => ({ ...previous, state: previous.state.id === null ? { ...previous.state, id } : previous.state, baseline: fingerprint(clean), sent: isNew ? null : previous.sent }));
    // The list asks the server again, and so does this screen: the saved template has the ids of the rows that were new.
    void invalidateForNotice(client, templateNotice(id));
    if (isNew) {
      // The builder of the saved template takes over from here, and the draft of the new one is not needed any more.
      router.replace(templateRoute(id) as never);
      void store.clear();
    }
  };

  const save = () => {
    if (busy !== null || awaiting) return;
    requireOnline(
      () => {
        void persist()
          .then((result) => {
            if (result !== null) afterSave(result);
          })
          .catch(() => undefined);
      },
      { toast },
    );
  };

  const togglePublish = () => {
    if (busy !== null || awaiting) return;
    requireOnline(() => {
      void (async () => {
        // A template with unsaved changes is saved first, then published (or taken back to a draft).
        let target = latest.current.id;
        if (target === null || dirty) {
          const result = await persist();
          if (result === null) return;
          afterSave(result);
          target = result.id;
        }
        setBusy('publish');
        try {
          await setTemplatePublished(target, !published, newIdempotencyKey());
          toast({ message: published ? UNPUBLISHED_MESSAGE : PUBLISHED_MESSAGE, tone: 'success' });
          void haptic('success');
          void invalidateForNotice(client, templateNotice(target));
        } catch (error) {
          toast({ message: isForbiddenError(error) ? NO_ACCESS_MESSAGE : published ? UNPUBLISH_FAILED_MESSAGE : PUBLISH_FAILED_MESSAGE, tone: 'danger' });
          void haptic('error');
        } finally {
          setBusy(null);
        }
      })().catch(() => undefined);
    }, { toast });
  };

  const discard = async () => {
    const sure = await confirm({ title: DISCARD_TITLE, message: DISCARD_MESSAGE, confirmLabel: 'Discard', destructive: true });
    if (!sure) return;
    void haptic('warning');
    setProblems([]);
    setRefusal(null);
    setRestoredWork(false);
    if (serverDraft !== null) {
      adopted.current = serverDraft.baseline;
      setDraft(serverDraft);
      return;
    }
    await store.clear();
  };

  /** The way out of "The server holds a different copy": the server's copy takes the place of the draft. */
  const reload = async () => {
    if (serverDraft === null) return;
    const sure = await confirm({ title: RELOAD_TITLE, message: RELOAD_MESSAGE, confirmLabel: 'Reload', destructive: true });
    if (!sure) return;
    void haptic('warning');
    setProblems([]);
    setRefusal(null);
    setRestoredWork(false);
    setCheckFailed(false);
    readFailed.current = false;
    heldError.current = null;
    adopted.current = serverDraft.baseline;
    setDraft(serverDraft);
    setDiverged(false);
  };

  /** Reads the template again after a save whose answer did not say whether it was written. */
  const reread = () => {
    void (async () => {
      const result = await query.refetch();
      readFailed.current = result.error != null;
      setCheckFailed(result.error != null);
      if (result.error != null) {
        void haptic('error');
        toTop();
      }
    })();
  };

  // The screen opens on a save that was not settled when it was last closed: the copy in the cache may be from before that save, so it
  // says nothing about it. The template is read again, and that copy settles it (or the read fails, and Try again is offered).
  const reopened = useRef(false);
  useEffect(() => {
    if (!ready || isNew || !access || templateId === null || sent === null || reopened.current || sentAt.current !== -1) return;
    reopened.current = true;
    sentAt.current = readCount;
    sentTime.current = Date.now();
    reread();
    // reread is a plain function of this render; the effect runs once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isNew, access, templateId, sent, readCount]);

  const removeSectionWith = async (key: string, opener?: SheetProps['opener']) => {
    const sure = await confirm({ title: DELETE_SECTION_TITLE, message: DELETE_SECTION_MESSAGE, confirmLabel: 'Delete', destructive: true, opener });
    if (!sure) return;
    void haptic('warning');
    change((next) => removeSection(next, key));
  };

  const removeQuestionWith = async (sectionKey: string, key: string, opener?: SheetProps['opener']) => {
    const sure = await confirm({ title: DELETE_QUESTION_TITLE, message: DELETE_QUESTION_MESSAGE, confirmLabel: 'Delete', destructive: true, opener });
    if (!sure) return;
    void haptic('warning');
    setEditing((open) => (open !== null && open.sectionKey === sectionKey && open.questionKey === key ? null : open));
    change((next) => removeQuestion(next, sectionKey, key));
  };

  const actions: BuilderActions = {
    sectionName: (key, name) => change((next) => renameSection(next, key, name)),
    moveSection: (key, to) => change((next) => moveSectionTo(next, key, to)),
    sectionMenu: (key, opener) => setMenu({ kind: 'section', key, opener }),
    addSection: () => {
      void haptic('light');
      change((next) => addSection(next).state);
    },
    openQuestion: (sectionKey, questionKey, opener) => {
      setEditing({ sectionKey, questionKey });
      setEditingOpener(opener);
    },
    moveQuestion: (sectionKey, key, to) => change((next) => moveQuestionTo(next, sectionKey, key, to)),
    questionMenu: (sectionKey, key, opener) => setMenu({ kind: 'question', sectionKey, key, opener }),
    addQuestion: (sectionKey) => {
      // The new question opens in its sheet at once, as on the website.
      const added = addQuestion(latest.current, sectionKey);
      change(() => added.state);
      setEditing({ sectionKey, questionKey: added.key });
      setEditingOpener(undefined);
    },
  };

  // Only a refusal of the server marks a part as refused. A problem the app found itself is shown at its question, in its own words.
  const marked: RefusalTargets = refusal?.targets ?? NO_TARGETS;
  // A problem goes as soon as the field it names no longer has it (the name was typed, the response was named); the rest stay until Save.
  const shownProblems = useMemo(() => {
    if (problems.length === 0) return problems;
    const now = validateTemplate(state);
    return problems.filter((problem) => now.some((found) => found.message === problem.message && found.question === problem.question && found.section === problem.section));
  }, [problems, state]);
  const questionProblems = useMemo(() => {
    const byQuestion: Record<string, string> = {};
    for (const problem of shownProblems) if (problem.question !== undefined && byQuestion[problem.question] === undefined) byQuestion[problem.question] = problem.message;
    return byQuestion;
  }, [shownProblems]);

  const nameProblem = shownProblems.some((problem) => problem.message === NAME_MESSAGE) ? NAME_MESSAGE : undefined;
  const questionTotal = questionCount(state);
  const summary = `${String(state.sections.length)} ${state.sections.length === 1 ? 'section' : 'sections'} · ${String(questionTotal)} ${questionTotal === 1 ? 'question' : 'questions'}`;
  const title = state.name.trim() === '' ? (isNew ? NEW_TITLE : 'Template') : state.name.trim();

  if (!access) {
    return (
      <StateFrame title="Template" onBack={goBack} testID="audit-builder-forbidden-screen">
        <ForbiddenState testID="audit-builder-forbidden" />
      </StateFrame>
    );
  }

  const error = query.error;
  const missing = (!isNew && templateId === null) || (isApiError(error) && error.status === 404);
  const denied = isApiError(error) && error.status === 403;
  // The builder shows the draft once it can: a new template at once, a saved one once the server answered (or once a stored draft
  // has work on it, so it can go on while offline).
  const readyNow = ready && (isNew || saved !== undefined || (restored && dirty));

  if (!readyNow) {
    return (
      <Screen testID="audit-builder" navBar={<NavBar testID="audit-builder-nav" title={title} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />} contentContainerStyle={{ paddingHorizontal: space.gutter, paddingTop: space.sm, gap: space.md }}>
        {missing ? (
          <EmptyState
            testID="audit-builder-missing"
            icon="board"
            title="Template not found"
            message="It may have been deleted since this link was made."
            action={{ label: 'Back to the templates', onPress: goBack }}
          />
        ) : denied ? (
          <ForbiddenState testID="audit-builder-denied" />
        ) : error !== null && error !== undefined ? (
          <ErrorState testID="audit-builder-error" title="Couldn't load the template" error={error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : (
          <Group>
            <Card padded>
              <View style={{ gap: space.md }}>
                <Skeleton width="30%" height={44} />
                <Skeleton width="45%" height={44} />
                <Skeleton width="100%" height={96} />
              </View>
            </Card>
            <Card>
              <SkeletonRow count={4} lines={2} />
            </Card>
            <Card>
              <SkeletonRow count={2} lines={2} />
            </Card>
          </Group>
        )}
      </Screen>
    );
  }

  // What the More actions menu of a section or a question offers: the website's own menu, with Move to another section for a question.
  let menuTitle: string | undefined;
  let menuEntries: ActionSheetAction[] = [];
  if (menu?.kind === 'section') {
    const key = menu.key;
    const opener = menu.opener;
    const position = state.sections.findIndex((section) => section.key === key);
    const section = state.sections[position];
    if (section !== undefined) {
      menuTitle = section.name.trim() === '' ? sectionStandIn(position) : section.name.trim();
      const up: ActionSheetAction[] = position > 0 ? [{ label: 'Move up', onPress: () => movedBy(() => change((next) => moveSectionTo(next, key, position - 1)), 'Section moved up') }] : [];
      const down: ActionSheetAction[] = position < state.sections.length - 1 ? [{ label: 'Move down', onPress: () => movedBy(() => change((next) => moveSectionTo(next, key, position + 1)), 'Section moved down') }] : [];
      const copy: ActionSheetAction = { label: 'Duplicate', icon: 'copy', onPress: () => change((next) => duplicateSection(next, key).state) };
      // The last section stays: a template needs one.
      const remove: ActionSheetAction[] = state.sections.length > 1 ? [{ label: 'Delete', icon: 'x-circle', destructive: true, onPress: () => void removeSectionWith(key, opener) }] : [];
      menuEntries = [...up, ...down, copy, ...remove];
    }
  } else if (menu?.kind === 'question') {
    const { sectionKey, key } = menu;
    const opener = menu.opener;
    const section = sectionAt(state, sectionKey);
    const question = section?.questions.find((entry) => entry.key === key);
    if (section !== undefined && section !== null && question !== undefined) {
      const position = section.questions.indexOf(question);
      menuTitle = question.label.trim() === '' ? UNTITLED_QUESTION : question.label.trim();
      const up: ActionSheetAction[] = position > 0 ? [{ label: 'Move up', onPress: () => movedBy(() => change((next) => moveQuestionBy(next, sectionKey, key, -1)), 'Question moved up') }] : [];
      const down: ActionSheetAction[] = position < section.questions.length - 1 ? [{ label: 'Move down', onPress: () => movedBy(() => change((next) => moveQuestionBy(next, sectionKey, key, 1)), 'Question moved down') }] : [];
      // A sheet lists the other sections: the menu closes by itself after an action, so a second menu could not open from here.
      const elsewhere: ActionSheetAction[] = state.sections.length > 1 ? [{ label: 'Move to another section', onPress: () => setMoveTo({ sectionKey, questionKey: key, opener }) }] : [];
      const copy: ActionSheetAction = { label: 'Duplicate', icon: 'copy', onPress: () => change((next) => duplicateQuestion(next, sectionKey, key).state) };
      const remove: ActionSheetAction = { label: 'Delete', icon: 'x-circle', destructive: true, onPress: () => void removeQuestionWith(sectionKey, key, opener) };
      menuEntries = [...up, ...down, ...elsewhere, copy, remove];
    }
  }

  const moving = moveTo === null ? undefined : state.sections.find((section) => section.key === moveTo.sectionKey)?.questions.find((question) => question.key === moveTo.questionKey);
  const otherSections = moveTo === null ? [] : state.sections.filter((section) => section.key !== moveTo.sectionKey);

  const note = archived
    ? null
    : isNew || state.id === null
      ? { title: NEW_TITLE, message: NEW_NOTE }
      : published
        ? { title: PUBLISHED_TITLE, message: PUBLISHED_NOTE }
        : saved === undefined
          ? null
          : { title: DRAFT_TITLE, message: DRAFT_NOTE };

  return (
    <>
      <Screen
        testID="audit-builder"
        scrollRef={scrollRef}
        navBar={<NavBar testID="audit-builder-nav" title={title} largeTitle subtitle={summary} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
        bottomInset={editable ? ACTION_BAR_BOTTOM + barHeight + space.xl : 0}
        contentContainerStyle={{ paddingHorizontal: space.gutter, paddingTop: space.sm, gap: space.md }}
      >
        {!online ? <OfflineBanner testID="audit-offline" status="offline" pendingCount={pending} /> : null}

        {diverged ? <Banner testID="audit-builder-diverged" tone="danger" icon="alert" title={DIVERGED_TITLE} message={DIVERGED_MESSAGE} action={{ label: 'Reload', onPress: () => void reload() }} /> : null}
        {checkFailed ? <Banner testID="audit-builder-check-failed" tone="danger" icon="alert" title={CHECK_FAILED_TITLE} message={CHECK_FAILED_MESSAGE} action={{ label: 'Try again', onPress: reread }} /> : null}
        {awaiting && !diverged && !checkFailed && busy !== 'save' ? <Banner testID="audit-builder-checking" tone="warn" icon="info" title={CHECKING_TITLE} message={CHECKING_MESSAGE} /> : null}
        {refusal !== null ? <Banner testID="audit-builder-refused" tone="danger" icon="alert" title={REFUSED_TITLE} message={refusal.message} /> : null}
        {shownProblems.length > 0 ? <Banner testID="audit-builder-problems" tone="danger" icon="alert" title={PROBLEMS_TITLE} message={problemSummary(shownProblems)} /> : null}
        {restoredWork && dirty ? <Banner testID="audit-builder-restored" tone="warn" icon="history" title={RESTORED_TITLE} message={RESTORED_NOTE} action={inert ? undefined : { label: 'Discard', onPress: () => void discard() }} /> : null}
        {archived ? <Banner testID="audit-builder-archived" tone="warn" icon="lock" title={ARCHIVED_TITLE} message={ARCHIVED_MESSAGE} /> : null}
        {!editable && !archived ? <Banner testID="audit-builder-readonly" tone="warn" icon="lock" title={READ_ONLY_TITLE} message={READ_ONLY_NOTE} /> : null}
        {note !== null ? <Banner testID="audit-builder-note" tone={published ? 'warn' : 'ok'} icon={published ? 'alert' : 'info'} title={note.title} message={note.message} /> : null}

        <View pointerEvents={inert ? 'none' : 'auto'} style={{ gap: space.md }}>
        <Group>
          <Card padded testID="audit-builder-details">
            <View style={{ gap: space.md }}>
              {editable ? (
                <>
                  <Field
                    testID="audit-builder-name"
                    label="Name"
                    value={state.name}
                    onChange={(name) => change((next) => setTemplateFields(next, { name }))}
                    placeholder="For example, Pool safety check"
                    maxLength={TEMPLATE_NAME_MAX}
                    returnKeyType="done"
                    error={nameProblem}
                  />
                  <Field
                    testID="audit-builder-category"
                    label="Category"
                    value={state.category}
                    onChange={(category) => change((next) => setTemplateFields(next, { category }))}
                    placeholder="For example, Operations"
                    maxLength={CATEGORY_MAX}
                    returnKeyType="done"
                  />
                  <TextArea testID="audit-builder-description" label="Description" value={state.description} onChange={(description) => change((next) => setTemplateFields(next, { description }))} placeholder="What the inspection is for" maxHeight={160} />
                </>
              ) : (
                <>
                  <Text role="title2" testID="audit-builder-name">
                    {state.name.trim() === '' ? 'Untitled template' : state.name}
                  </Text>
                  {state.category.trim() !== '' ? (
                    <Text role="caption" tone="muted" testID="audit-builder-category">
                      {state.category}
                    </Text>
                  ) : null}
                  {state.description.trim() !== '' ? (
                    <Text role="body" tone="muted" testID="audit-builder-description">
                      {state.description}
                    </Text>
                  ) : null}
                </>
              )}
            </View>
          </Card>
        </Group>

        <Group>
          <Section title="Sections" variant="small">
            <BuilderSections state={state} readOnly={!editable} marked={marked} problems={questionProblems} onDragChange={setDragging} actions={actions} />
          </Section>
        </Group>
        {editable && dirty ? (
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            {NOT_SAVED_YET}
          </Text>
        ) : null}
        </View>
      </Screen>

      {editable ? (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', opacity: 0, left: ACTION_BAR_SIDE, right: ACTION_BAR_SIDE }} onLayout={(event) => {
          const next = event.nativeEvent.layout.height;
          setBarHeight((previous) => (Math.abs(previous - next) < 1 ? previous : next));
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 }}>
            <View style={{ flex: 1 }}>
              <Button label={published ? 'Unpublish' : 'Publish'} variant="tinted" block accessible={false} onPress={() => undefined} />
            </View>
            <View style={{ flex: BAR_PRIMARY_FLEX }}>
              <Button label="Save" icon="check" block accessible={false} onPress={() => undefined} />
            </View>
          </View>
        </View>
      ) : null}
      {editable ? (
        <FloatingActionBar
          testID="audit-builder-bar"
          secondary={{ label: published ? 'Unpublish' : 'Publish', variant: 'tinted', onPress: togglePublish, disabled: busy !== null || awaiting }}
          primary={{ label: 'Save', icon: 'check', onPress: save, loading: busy === 'save', loadingLabel: 'Saving', disabled: busy === 'publish' || (awaiting && busy !== 'save') }}
        />
      ) : null}

      <QuestionSheet visible={editing !== null} editing={editing} opener={editingOpener} onClose={() => setEditing(null)} state={state} change={change} locked={inert} />
      <ActionSheet visible={menu !== null} onClose={() => setMenu(null)} opener={menu?.opener} title={menuTitle} actions={menuEntries} />
      <Sheet
        visible={moveTo !== null && moving !== undefined}
        onClose={() => setMoveTo(null)}
        title="Move to which section?"
        subtitle={moving === undefined ? undefined : moving.label.trim() === '' ? UNTITLED_QUESTION : moving.label.trim()}
        opener={moveTo?.opener}
      >
        <View style={{ gap: space.sm }}>
          <Card>
            {otherSections.map((section) => (
              <Row
                key={section.key}
                testID={`audit-builder-move-to-${section.key}`}
                icon="board"
                title={section.name.trim() === '' ? sectionStandIn(state.sections.indexOf(section)) : section.name.trim()}
                subtitle={`${String(section.questions.length)} ${section.questions.length === 1 ? 'question' : 'questions'}`}
                onPress={() => {
                  const { sectionKey, questionKey } = moveTo as MoveTo;
                  change((next) => moveQuestionToSection(next, sectionKey, questionKey, section.key));
                  setMoveTo(null);
                }}
              />
            ))}
          </Card>
        </View>
      </Sheet>
    </>
  );
}

