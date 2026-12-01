/**
 * Wave A contract run against the LOCAL portal (A-APP-90 acceptance 5). Skipped unless `CORAFLOW_LOCAL_API` is set.
 *
 * It signs in as a seeded person of each role and calls every api function of the six Wave A modules once, through the
 * module's own function (which reads the answer with the module's own zod schema), against a copy of the portal running on
 * this machine on a throw-away sqlite database. Never production: the base URL must point at this machine, and the run
 * refuses anything else.
 *
 *   CORAFLOW_LOCAL_API     the base URL, for example http://127.0.0.1:8099/api/v1
 *   CORAFLOW_LOCAL_USERS   the credentials file that `local-portal/seed-local-portal.php` wrote (people and a random password)
 *   CORAFLOW_LOCAL_REPORT  optional: a file to write the results to, as JSON (module, call, role, outcome, status)
 *
 * How to bring the portal up: docs/qa/wave-a-integration.md, section 4.1 ("Running it"). The credentials file holds the
 * password; it lives outside every repository and nothing in this file knows a password or a staff id.
 *
 * Each case ends in one of: `ok` (the answer passed the module's schema), `refused` (the portal answered 4xx on purpose and
 * the case says why: a call that needs a person's phone, an outside service or a state the seed does not hold), or a failure
 * (a schema mismatch, a 5xx, or an answer the module could not read). A 5xx is always a failure, whatever a case lists as a
 * refusal. Failures are the mismatches the QA document lists.
 *
 * The seed holds more feed posts and more notifications than the app reads at a time, so the second page of each list is read
 * through the cursor the first page gave (plan 5.4). A seed that holds less fails the run: it does not quietly skip the cursor.
 */
import { request } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';

import { api, configureApi, isApiError, type FetchLike } from '@/lib/api';
import { postLogin } from '@/lib/auth/api';
import { getHomeCard, parseOrderAnswer, QUICK_ACTIONS_PATH } from '@/modules/home/extras/api';
import { dismissPrompt, getHome, getInboxCounts as homeInboxCounts, selectInboxCounts } from '@/modules/home/api';
import { FEED_PAGE_SIZE, getFeed, getInstagram, getPost, getReactions, reactionBody, reactionPath } from '@/modules/feed/api';
import { buildPostForm, createPost, getReactors, postPath, translate } from '@/modules/feed/compose/api';
import { getInboxCounts, getNotifications, NOTIFICATIONS_PAGE_SIZE, readPath, READ_ALL_PATH } from '@/modules/notification/api';
import {
  changePassword,
  fetchProfile,
  saveChannel,
  sendEmailVerification,
  sendPhoneCode,
  updateEmail,
  verifyPhoneCode,
} from '@/modules/profile/api';
import {
  addPasskey,
  connectApple,
  disconnectSocial,
  getPasskeyChallenge,
  getSecurity,
  removePasskey,
  removePin,
  setPin,
  startGoogleConnect,
} from '@/modules/profile/security/api';
import { fetchWifi, requestDevice, resetCode, signOutDevice } from '@/modules/wifi/api';
import {
  decisionEntry,
  fetchRequests,
  fetchUserCode,
  resetCodeById,
  resetUserCode,
  searchCodes,
  setMacLock,
} from '@/modules/wifi/admin/api';
import { fetchFreedomMenu } from '@/modules/freedom_menu/api';
import { freedomMenuAnswerSchema, menuItemSchema } from '@/modules/freedom_menu/schemas';
import { feedItemSchema, parseFeedItem, parseReactionAnswer } from '@/modules/feed/schemas';
import { UNREAD_COUNT_KEY } from '@/modules/notification/keys';
import { inboxCountsSchema, notificationSchema, parseInboxCounts } from '@/modules/notification/schemas';
import { profileSchema } from '@/modules/profile/schemas';
import { wifiAnswerSchema } from '@/modules/wifi/schemas';
import { codeRowSchema, requestRowSchema, userStateSchema } from '@/modules/wifi/admin/schemas';

/** The run is on only when both the base URL and the credentials file are given. Pure, so the default run can prove it. */
function contractRunEnabled(env: Record<string, string | undefined>): boolean {
  return (env.CORAFLOW_LOCAL_API ?? '') !== '' && (env.CORAFLOW_LOCAL_USERS ?? '') !== '';
}

/** The hosts that are this machine. A name that only starts or ends like one (127.0.0.1.example.test) is not. */
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/**
 * Refuses any base URL that is not plain http on this machine. The run makes writes (a password change, a post, WiFi resets,
 * a MAC lock), so it must never reach another server, whatever the variable says.
 */
function assertLocal(base: string): void {
  let target: URL;
  try {
    target = new URL(base);
  } catch {
    throw new Error('The contract run only talks to a portal on this machine. The base URL is not a URL.');
  }
  if (target.protocol !== 'http:' || target.username !== '' || target.password !== '' || !LOCAL_HOSTS.has(target.hostname)) {
    throw new Error('The contract run only talks to a portal on this machine. Refusing a remote base URL.');
  }
}

const BASE = process.env.CORAFLOW_LOCAL_API ?? '';
const USERS_FILE = process.env.CORAFLOW_LOCAL_USERS ?? '';
const REPORT_FILE = process.env.CORAFLOW_LOCAL_REPORT ?? '';

const enabled = contractRunEnabled(process.env);
const suite = enabled ? describe : describe.skip;

// Every request boots the portal's whole framework on a single-threaded local server: a role-by-role read takes a while.
jest.setTimeout(180_000);

// ---------------------------------------------------------------------------------------------------------
// A fetch for Node (the Jest environment of React Native has none that reaches a server)
// ---------------------------------------------------------------------------------------------------------

/** The text parts of the app's FormData. A file part cannot be sent from Node: the run sends text only. */
function multipart(body: unknown): { type: string; data: Buffer } {
  const boundary = `----coraflow${Date.now().toString(16)}`;
  const chunks: string[] = [];
  for (const [name, value] of (body as FormData).entries()) {
    if (typeof value !== 'string') throw new Error('The contract run sends text parts only.');
    chunks.push(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  }
  chunks.push(`--${boundary}--\r\n`);
  return { type: `multipart/form-data; boundary=${boundary}`, data: Buffer.from(chunks.join('')) };
}

const nodeFetch: FetchLike = (url, init) =>
  new Promise((resolve, reject) => {
    const target = new URL(url);
    const headers: Record<string, string> = {};
    const given = init.headers as Record<string, string> | undefined;
    for (const [name, value] of Object.entries(given ?? {})) headers[name] = String(value);
    let payload: Buffer | undefined;
    if (typeof init.body === 'string') payload = Buffer.from(init.body);
    else if (init.body) {
      const form = multipart(init.body);
      headers['Content-Type'] = form.type;
      payload = form.data;
    }
    if (payload) headers['Content-Length'] = String(payload.length);
    const req = request(
      // An IPv6 host comes in brackets ([::1]); Node's request wants it without them.
      { host: target.hostname.replace(/^\[(.*)\]$/, '$1'), port: target.port, path: `${target.pathname}${target.search}`, method: init.method ?? 'GET', headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: { get: (name: string) => (res.headers[name.toLowerCase()] as string | undefined) ?? null },
            text: async () => text,
          } as never);
        });
      },
    );
    req.on('error', reject);
    req.setTimeout(30_000, () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });

// ---------------------------------------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------------------------------------

type Role = 'admin' | 'hod' | 'hrHod' | 'employee' | 'security' | 'sysadmin' | 'wifiApprover';

interface Credentials {
  password: string;
  users: Record<Role, { staff_id: string; id: number; role: string }>;
  feed_post_ids: number[];
  wifi_code_ids: { employee: number; hod: number; hrHod: number; security: number };
  wifi_device_request_id: number;
}

type Outcome = 'ok' | 'refused' | 'failed';

interface Result {
  task: string;
  module: string;
  call: string;
  role: Role;
  outcome: Outcome;
  status: number | null;
  note: string;
}

const results: Result[] = [];
const tokens: Partial<Record<Role, string>> = {};
let current: Role = 'employee';
let creds: Credentials;

/** What went wrong, without any value from an answer: the status and code of an ApiError, or the issue paths of a schema error. */
function describeFailure(error: unknown): { status: number | null; note: string } {
  if (isApiError(error)) {
    const fields = Object.entries(error.fields).map(([name, messages]) => `${name}: ${messages[0] ?? ''}`);
    return { status: error.status, note: `HTTP ${error.status} ${error.code}${error.reason ? ` (${error.reason})` : ''}${fields.length > 0 ? ` [${fields.join('; ')}]` : ''}` };
  }
  const issues = (error as { issues?: { path: (string | number)[]; message: string }[] }).issues;
  if (Array.isArray(issues)) return { status: null, note: `schema: ${issues.slice(0, 4).map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ')}` };
  return { status: null, note: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200) };
}

interface CaseOptions {
  /** The call is expected to be refused with one of these 4xx statuses, for this reason (it needs a phone, an outside service or a state the seed lacks). */
  refused?: { statuses: number[]; why: string };
}

/**
 * The cursor a first page gives for the next one. The seed holds more rows than one page, so a first page without a cursor is
 * not a pass: it would mean the cursor was never followed.
 */
function nextCursor(meta: { next_cursor?: string | number | null } | undefined, call: string): string {
  if (typeof meta?.next_cursor !== 'string' || meta.next_cursor === '') {
    throw new Error(`${call}: the first page gave no cursor. The seed must hold more rows than the app reads at a time.`);
  }
  return meta.next_cursor;
}

/** Runs one api function as a role and records what happened. A failure fails the test with the note. */
async function runCase<T>(task: string, module: string, call: string, role: Role, fn: () => Promise<T>, options: CaseOptions = {}): Promise<T | undefined> {
  current = role;
  try {
    const value = await fn();
    results.push({ task, module, call, role, outcome: 'ok', status: 200, note: '' });
    return value;
  } catch (error) {
    const { status, note } = describeFailure(error);
    // A refusal is a 4xx only. A 5xx is a server fault whatever a case lists: it fails the run.
    if (options.refused && isApiError(error) && error.status >= 400 && error.status < 500 && options.refused.statuses.includes(error.status)) {
      results.push({ task, module, call, role, outcome: 'refused', status, note: `${note}: ${options.refused.why}` });
      return undefined;
    }
    results.push({ task, module, call, role, outcome: 'failed', status, note });
    throw new Error(`${module}.${call} as ${role}: ${note}`);
  }
}

suite('Wave A contract run against the local portal', () => {
  beforeAll(async () => {
    assertLocal(BASE);
    creds = JSON.parse(readFileSync(USERS_FILE, 'utf8')) as Credentials;
    configureApi({
      baseUrl: BASE,
      appVersion: '3.0.0',
      buildNumber: '200',
      platform: 'ios',
      getToken: async () => tokens[current] ?? null,
      getDeviceId: async () => 'contract-run-device',
      fetch: nodeFetch,
      random: () => 0,
    });
    const roles = Object.keys(creds.users) as Role[];
    for (const role of roles) {
      const shared = role === 'security' || role === 'sysadmin';
      const payload = await postLogin({
        user_id: creds.users[role].staff_id,
        password: creds.password,
        device: { id: `contract-run-${role}`, name: 'Contract run', platform: 'ios', app_version: '3.0.0', os_version: '18.0', shared },
      });
      tokens[role] = payload.token;
    }
  }, 60_000);

  afterAll(() => {
    const summary = {
      ok: results.filter((entry) => entry.outcome === 'ok').length,
      refused: results.filter((entry) => entry.outcome === 'refused').length,
      failed: results.filter((entry) => entry.outcome === 'failed').length,
    };
    console.log(`CONTRACT ${JSON.stringify(summary)}`);
    if (REPORT_FILE !== '') writeFileSync(REPORT_FILE, JSON.stringify({ summary, results }, null, 2));
  });

  const READ_ROLES: Role[] = ['admin', 'hod', 'hrHod', 'employee', 'security', 'sysadmin'];

  // ------------------------------------------------------------------------------------------ capabilities
  it('answers GET /me for every role, with the Wave A keys the launcher and the tabs rely on', async () => {
    for (const role of READ_ROLES) {
      const me = await runCase('A-APP-90', 'auth', 'GET /me', role, async () => (await api.get<{ capabilities: string[] }>('/me')).data);
      const caps = me?.capabilities ?? [];
      // HOME-04: WiFi and Freedom Menu get a tile, the four tabs never do.
      expect(caps).toContain('wifi.menu');
      expect(caps).toContain('freedom_menu.menu');
      for (const never of ['home.menu', 'feed.menu', 'notification.menu', 'profile.menu']) expect(caps).not.toContain(never);
      for (const need of ['home.access', 'feed.access', 'notification.access', 'profile.access', 'freedom_menu.access', 'wifi.access']) expect(caps).toContain(need);
    }
  });

  // ------------------------------------------------------------------------------------------------- Home
  describe('home (A-APP-10, A-APP-11)', () => {
    it('getHome and the Inbox counts, for every role', async () => {
      for (const role of READ_ROLES) {
        const home = await runCase('A-APP-10', 'home', 'getHome', role, () => getHome());
        expect(Array.isArray(home?.data.needs_you)).toBe(true);
        const counts = await runCase('A-APP-10', 'home', 'getInboxCounts + selectInboxCounts', role, async () => selectInboxCounts(await homeInboxCounts()));
        expect(counts).toBeDefined();
      }
    });

    it('getHome as another profile (Viewing as), for Admin', async () => {
      const home = await runCase('A-APP-11', 'home', 'getHome(profile)', 'admin', () => getHome('employee'));
      expect(home?.data.previewing).toBe(true);
    });

    it('getHomeCard for a card of the Admin layout', async () => {
      const home = await runCase('A-APP-11', 'home', 'getHome (card ids)', 'admin', () => getHome());
      const id = home?.data.cards.items[0]?.id;
      expect(typeof id).toBe('string');
      await runCase('A-APP-11', 'home', 'getHomeCard', 'admin', () => getHomeCard(String(id)));
    });

    it('dismissPrompt and the quick-actions order', async () => {
      await runCase('A-APP-10', 'home', 'dismissPrompt', 'employee', () => dismissPrompt('pin'));
      const answer = await runCase('A-APP-11', 'home', 'PUT /me/quick-actions (parseOrderAnswer)', 'employee', async () => {
        const { data } = await api.put<unknown>(QUICK_ACTIONS_PATH, { order: [] });
        const order = parseOrderAnswer(data);
        if (order === null) throw new Error('the answer is not {order: string[]}');
        return order;
      });
      expect(Array.isArray(answer)).toBe(true);
    });
  });

  // ------------------------------------------------------------------------------------------------- Feed
  describe('feed (A-APP-20, A-APP-21)', () => {
    it('getFeed (page one, then page two through its cursor), getPost, getInstagram and getReactions, for every role', async () => {
      for (const role of READ_ROLES) {
        const first = await runCase('A-APP-20', 'feed', 'getFeed', role, () => getFeed(undefined));
        expect(first?.data.length).toBe(FEED_PAGE_SIZE);
        const cursor = nextCursor(first?.meta, 'getFeed');
        const second = await runCase('A-APP-20', 'feed', 'getFeed (next page)', role, () => getFeed(cursor));
        expect(second?.data.length).toBeGreaterThan(0);
        expect(second?.meta.has_more).toBe(false);
        // Two pages, no post twice, and every seeded post on one of them: the cursor lost nothing and repeated nothing.
        const keys = [...(first?.data ?? []), ...(second?.data ?? [])].map((item) => item.key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const id of creds.feed_post_ids) expect(keys).toContain(`post_${id}`);
        await runCase('A-APP-20', 'feed', 'getPost', role, () => getPost(String(creds.feed_post_ids[0])));
        await runCase('A-APP-20', 'feed', 'getInstagram', role, () => getInstagram());
        await runCase('A-APP-20', 'feed', 'getReactions', role, () => getReactions(creds.feed_post_ids.map((id) => `post_${id}`)));
      }
    });

    it('a heart: PUT /feed/items/{key}/reaction (the outbox kind reaction), and who gave it', async () => {
      const key = `post_${creds.feed_post_ids[0]}`;
      // The outbox hands this answer to the module's own reader (parseReactionAnswer, the same as the heart's handler).
      const heart = (reacted: boolean) => async () => {
        const answer = parseReactionAnswer((await api.put<unknown>(reactionPath(key), reactionBody(reacted))).data);
        if (answer === null) throw new Error('the answer is not {count, reacted}');
        return answer;
      };
      const answer = await runCase('A-APP-20', 'feed', 'reaction (setReaction path)', 'employee', heart(true));
      expect(answer).toMatchObject({ reacted: true });
      const people = await runCase('A-APP-21', 'feed', 'getReactors', 'employee', () => getReactors(key));
      expect(people?.people.length).toBeGreaterThan(0);
      const back = await runCase('A-APP-20', 'feed', 'reaction (taken back)', 'employee', heart(false));
      expect(back).toMatchObject({ reacted: false });
    });

    it('a post: create, edit (PATCH, the outbox kind post_update), delete (DELETE, the outbox kind post_delete)', async () => {
      const created = await runCase('A-APP-21', 'feed', 'createPost', 'admin', () =>
        createPost(buildPostForm({ body: 'A made-up post from the contract run.', youtube: '', photos: [] }), `contract-${Date.now()}`),
      );
      expect(created?.post_id).toBeGreaterThan(0);
      const id = created?.post_id as number;
      // The edit answers the entry: the outbox hands it to the module's own reader (parseFeedItem, the same as the edit's handler).
      await runCase('A-APP-21', 'feed', 'updatePost (PATCH path)', 'admin', async () => {
        const edited = parseFeedItem((await api.request<unknown>('PATCH', postPath(id), { body: { body: 'The same post, edited.' } })).data);
        if (edited === null) throw new TypeError('The edit answer is not a post');
        expect(edited.text).toBe('The same post, edited.');
        return edited;
      });
      await runCase('A-APP-21', 'feed', 'deletePost (DELETE path)', 'admin', () => api.request('DELETE', postPath(id)));
    });

    it('translate: refused on purpose (the call is made with empty text; a real translation needs a public web service)', async () => {
      await runCase('A-APP-21', 'feed', 'translate', 'employee', () => translate(' '), {
        refused: { statuses: [422], why: 'an empty text is a validation error; the success path calls an outside translation service, which this run never reaches' },
      });
    });
  });

  // ------------------------------------------------------------------------------------- Notification
  describe('notification (A-APP-30)', () => {
    it('getNotifications for every role', async () => {
      for (const role of READ_ROLES) {
        await runCase('A-APP-30', 'notification', 'getNotifications', role, () => getNotifications(undefined));
      }
    });

    it('getNotifications: page two through the cursor page one gave (the employee has more than one page)', async () => {
      const first = await runCase('A-APP-30', 'notification', 'getNotifications (page one)', 'employee', () => getNotifications(undefined));
      const firstRows = first?.data ?? [];
      expect(firstRows.length).toBe(NOTIFICATIONS_PAGE_SIZE);
      const cursor = nextCursor(first?.meta, 'getNotifications');
      const second = await runCase('A-APP-30', 'notification', 'getNotifications (next page)', 'employee', () => getNotifications(cursor));
      const secondRows = second?.data ?? [];
      expect(secondRows.length).toBeGreaterThan(0);
      expect(secondRows.length).toBeLessThan(NOTIFICATIONS_PAGE_SIZE);
      expect(second?.meta.has_more).toBe(false);
      // No row on both pages, and page two goes on where page one stopped: newest first, so never newer than page one's last row.
      const ids = [...firstRows, ...secondRows].map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
      const last = firstRows[firstRows.length - 1];
      const next = secondRows[0];
      expect(last).toBeDefined();
      expect(next).toBeDefined();
      expect(Date.parse(next.createdAt)).toBeLessThanOrEqual(Date.parse(last.createdAt));
    });

    it('read one (POST /notifications/{id}/read), read all (POST /notifications/read-all), and the counts after', async () => {
      const page = await runCase('A-APP-30', 'notification', 'getNotifications (rows)', 'employee', () => getNotifications(undefined));
      const first = page?.data[0];
      expect(first).toBeDefined();
      const unreadBefore = page?.meta.unread_count ?? 0;
      await runCase('A-APP-30', 'notification', 'read (outbox kind read)', 'employee', () => api.post(readPath(first?.id as number)));
      const all = await runCase('A-APP-30', 'notification', 'read all (outbox kind read_all)', 'employee', async () => (await api.post<{ updated: number }>(READ_ALL_PATH)).data);
      // One was read a moment ago, so read all changes every other unread row.
      expect(all?.updated).toBe(unreadBefore - 1);
      // The notification module's own call, read the way its hook reads the cached answer (useInboxCounts).
      const counts = await runCase('A-APP-30', 'notification', 'getInboxCounts (after read all)', 'employee', async () => parseInboxCounts((await getInboxCounts()).data));
      expect(counts?.counts[UNREAD_COUNT_KEY]).toBe(0);
    });
  });

  // ------------------------------------------------------------------------------------------------ Profile
  describe('profile (A-APP-40)', () => {
    it('fetchProfile for every role', async () => {
      for (const role of READ_ROLES) await runCase('A-APP-40', 'profile', 'fetchProfile', role, () => fetchProfile());
    });

    it('updateEmail, saveChannel, and the e-mail verification', async () => {
      const outcome = await runCase('A-APP-40', 'profile', 'updateEmail (PATCH /me/profile)', 'employee', () => updateEmail('contract.employee@example.test'));
      expect(outcome?.profile.user.email).toBe('contract.employee@example.test');
      await runCase('A-APP-40', 'profile', 'saveChannel', 'employee', () => saveChannel('none'));
      await runCase('A-APP-40', 'profile', 'saveChannel (back)', 'employee', () => saveChannel('whatsapp'));
      await runCase('A-APP-40', 'profile', 'sendEmailVerification', 'employee', () => sendEmailVerification(), {
        refused: { statuses: [409, 429], why: 'the e-mail change just before it already sent the one verification mail a minute (the mail driver is a local array)' },
      });
    });

    it('the phone code: refused here (it is sent on WhatsApp, which this portal does not have)', async () => {
      await runCase('A-APP-40', 'profile', 'sendPhoneCode', 'employee', () => sendPhoneCode(), {
        refused: { statuses: [409, 422, 429], why: 'the seeded person has no saved phone number, and a local portal has no WhatsApp gateway' },
      });
      await runCase('A-APP-40', 'profile', 'verifyPhoneCode', 'employee', () => verifyPhoneCode('123456'), {
        refused: { statuses: [422, 404, 409], why: 'no code was ever sent' },
      });
    });
  });

  // -------------------------------------------------------------------------------------------- Security
  describe('profile security (A-APP-41)', () => {
    it('getSecurity for every role', async () => {
      for (const role of READ_ROLES) await runCase('A-APP-41', 'profile', 'getSecurity', role, () => getSecurity());
    });

    it('sets a PIN and removes it again, with the password the portal asks for', async () => {
      const result = await runCase('A-APP-41', 'profile', 'setPin', 'employee', () => setPin({ pin: '739150', pinConfirmation: '739150' }, creds.password));
      expect(result).toBeDefined();
      await runCase('A-APP-41', 'profile', 'removePin', 'employee', () => removePin(creds.password));
    });

    it('the passkey, Apple and Google calls: answered or refused for a stated reason, never a 5xx', async () => {
      const challenge = await runCase('A-APP-41', 'profile', 'getPasskeyChallenge', 'employee', () => getPasskeyChallenge(creds.password), {
        refused: { statuses: [404, 422], why: 'the passkey switch is off on this portal' },
      });
      await runCase('A-APP-41', 'profile', 'addPasskey', 'employee', () => addPasskey({ challengeId: challenge?.challengeId ?? 'none', response: { id: 'x', type: 'public-key', response: { clientDataJSON: 'x', attestationObject: 'x' } } }, creds.password), {
        refused: { statuses: [404, 422], why: 'a made-up credential is refused' },
      });
      await runCase('A-APP-41', 'profile', 'removePasskey', 'employee', () => removePasskey('0', creds.password), {
        refused: { statuses: [404, 422], why: 'no such passkey' },
      });
      await runCase('A-APP-41', 'profile', 'connectApple', 'employee', () => connectApple({ identityToken: 'made-up-identity-token', nonce: 'made-up-nonce-0123456789-abcdef' }, creds.password), {
        refused: { statuses: [404, 422], why: 'a made-up Apple identity token is refused' },
      });
      await runCase('A-APP-41', 'profile', 'startGoogleConnect', 'employee', () => startGoogleConnect(creds.password), {
        refused: { statuses: [404, 409, 422], why: 'the portal answers google_connect_unavailable: no Google OAuth client is configured on a local portal, switch or not' },
      });
      await runCase('A-APP-41', 'profile', 'disconnectSocial', 'employee', () => disconnectSocial('google', creds.password), {
        refused: { statuses: [404, 422], why: 'nothing is connected' },
      });
    });
  });

  // -------------------------------------------------------------------------------------------------- WiFi
  describe('wifi (A-APP-50, A-APP-51)', () => {
    // Every role holds wifi.access (the /me case above), so every role reads its WiFi screen. The seed gives the employee, the
    // HOD, the HR HOD and the security account a code; Admin and sysadmin hold none and read the screen without one.
    it('fetchWifi for every role, with a code and without one', async () => {
      for (const role of READ_ROLES) {
        await runCase('A-APP-50', 'wifi', 'fetchWifi', role, () => fetchWifi());
      }
    });

    it('asks for another device, signs a device out and resets the code', async () => {
      const request = await runCase('A-APP-50', 'wifi', 'requestDevice', 'employee', () => requestDevice('I have a second phone for work.'));
      expect(request).toBeDefined();
      await runCase('A-APP-50', 'wifi', 'signOutDevice', 'employee', () => signOutDevice('AA:BB:CC:DD:EE:01'));
      await runCase('A-APP-50', 'wifi', 'resetCode', 'employee', () => resetCode());
    });

    it('the approver: requests, codes, one person, reset, MAC lock, approve and reject', async () => {
      const requests = await runCase('A-APP-51', 'wifi', 'fetchRequests', 'wifiApprover', () => fetchRequests(undefined));
      expect(requests?.data.length).toBeGreaterThan(0);
      await runCase('A-APP-51', 'wifi', 'searchCodes', 'wifiApprover', () => searchCodes('TEST'));
      await runCase('A-APP-51', 'wifi', 'fetchUserCode', 'wifiApprover', () => fetchUserCode(creds.users.employee.staff_id));
      // Three different people's codes: a reset in progress refuses another reset of the same code.
      await runCase('A-APP-51', 'wifi', 'resetUserCode', 'wifiApprover', () => resetUserCode(creds.users.hrHod.staff_id));
      await runCase('A-APP-51', 'wifi', 'resetCodeById', 'wifiApprover', () => resetCodeById(creds.wifi_code_ids.hod));
      await runCase('A-APP-51', 'wifi', 'setMacLock', 'wifiApprover', () => setMacLock(creds.wifi_code_ids.security, true));
      const entry = decisionEntry('approve', creds.wifi_device_request_id);
      await runCase('A-APP-51', 'wifi', 'decisionEntry (approve)', 'wifiApprover', () => api.request(entry.method, entry.path, { body: { note: 'ok' } }));
      const rejection = decisionEntry('reject', creds.wifi_device_request_id);
      await runCase('A-APP-51', 'wifi', 'decisionEntry (reject, already decided)', 'wifiApprover', () => api.request(rejection.method, rejection.path, { body: { note: 'no' } }), {
        refused: { statuses: [409, 422, 404], why: 'the request was approved a moment ago' },
      });
    });
  });

  // ------------------------------------------------------------------------------------------ Freedom Menu
  describe('freedom menu (A-APP-60)', () => {
    it('fetchFreedomMenu for every role', async () => {
      for (const role of READ_ROLES) {
        const menu = await runCase('A-APP-60', 'freedom_menu', 'fetchFreedomMenu', role, () => fetchFreedomMenu());
        expect(menu?.data.items.length).toBeGreaterThan(0);
      }
    });
  });

  // ------------------------------------------------------------------------------------------ shape drift
  // The module readers are tolerant on purpose (an optional field, a default), so a field the server stopped sending would not
  // fail a parse. This lists, for the main answers, the top-level fields the module declares and the server does not send, and
  // the other way round. The one known drift (the `code` field of a codes row, QA document section 4.3) is pinned: a new drift,
  // or the known one going away, fails the run so the QA document is brought up to date. The Inbox counts reader is tolerant by
  // design (a bad answer reads as no counts), so the raw counts answer is also read with the strict schema here.
  describe('shape drift (declared and sent fields compared)', () => {
    const drift: { call: string; task: string; declaredNotSent: string[]; sentNotDeclared: string[] }[] = [];

    const keysOf = (schema: unknown): string[] => {
      const shape = (schema as { shape?: Record<string, unknown> }).shape ?? (schema as { _def?: { shape?: () => Record<string, unknown> } })._def?.shape?.();
      return shape ? Object.keys(shape) : [];
    };

    function compare(task: string, call: string, schema: unknown, sent: unknown): void {
      if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) {
        drift.push({ call, task, declaredNotSent: ['(answer is not an object)'], sentNotDeclared: [] });
        return;
      }
      const declared = keysOf(schema);
      const got = Object.keys(sent);
      drift.push({ call, task, declaredNotSent: declared.filter((key) => !got.includes(key)), sentNotDeclared: got.filter((key) => !declared.includes(key)) });
    }

    it('compares the answers of the main reads', async () => {
      current = 'employee';
      const wifi = (await api.get<Record<string, unknown>>('/wifi')).data;
      compare('A-APP-50', 'GET /wifi', wifiAnswerSchema, wifi);
      const counts = (await api.get<Record<string, unknown>>('/inbox/counts')).data;
      compare('A-APP-30', 'GET /inbox/counts', inboxCountsSchema, counts);
      const strict = inboxCountsSchema.safeParse(counts);
      expect(strict.success ? [] : strict.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)).toEqual([]);
      const notifications = (await api.get<Record<string, unknown>[]>('/notifications')).data;
      compare('A-APP-30', 'GET /notifications (a row)', notificationSchema, notifications[0]);
      const profile = (await api.get<Record<string, unknown>>('/me/profile')).data;
      compare('A-APP-40', 'GET /me/profile', profileSchema, profile);
      const feed = (await api.get<Record<string, unknown>[]>('/feed')).data;
      compare('A-APP-20', 'GET /feed (a row)', feedItemSchema, feed[0]);
      const menu = (await api.get<{ items: Record<string, unknown>[] } & Record<string, unknown>>('/freedom-menu')).data;
      compare('A-APP-60', 'GET /freedom-menu', freedomMenuAnswerSchema, menu);
      compare('A-APP-60', 'GET /freedom-menu (an item)', menuItemSchema, menu.items[0]);
      current = 'wifiApprover';
      const requests = (await api.get<Record<string, unknown>[]>('/wifi/device-requests', { query: { status: 'all' } })).data;
      compare('A-APP-51', 'GET /wifi/device-requests (a row)', requestRowSchema, requests[0]);
      const codes = (await api.get<Record<string, unknown>[]>('/wifi/admin/codes', { query: { q: 'TEST' } })).data;
      compare('A-APP-51', 'GET /wifi/admin/codes (a row)', codeRowSchema, codes[0]);
      const user = (await api.get<Record<string, unknown>>(`/wifi/admin/users/${creds.users.employee.staff_id}`)).data;
      compare('A-APP-51', 'GET /wifi/admin/users/{staffId}', userStateSchema, user);
      console.log(`DRIFT ${JSON.stringify(drift)}`);
      if (REPORT_FILE !== '') writeFileSync(`${REPORT_FILE}.drift.json`, JSON.stringify(drift, null, 2));
      expect(drift).toHaveLength(10);
      const found = drift.filter((entry) => entry.declaredNotSent.length > 0 || entry.sentNotDeclared.length > 0);
      expect(found).toEqual([{ call: 'GET /wifi/admin/codes (a row)', task: 'A-APP-51', declaredNotSent: [], sentNotDeclared: ['code'] }]);
    });
  });

  // The password change goes last: it ends the person's tokens.
  describe('the password change (A-APP-40), last', () => {
    it('changePassword', async () => {
      await runCase('A-APP-40', 'profile', 'changePassword', 'hrHod', () =>
        changePassword({ currentPassword: creds.password, password: `${creds.password}-new`, passwordConfirmation: `${creds.password}-new` }),
      );
      // The device that changed the password keeps its session (the portal ends the person's other tokens, not this one).
      current = 'hrHod';
      await api.get('/me');
    });
  });
});

// These run in the default suite, with no portal: they pin the two guards that keep the writes above off any other server.
describe('the guards of the contract run', () => {
  it('is off unless both CORAFLOW_LOCAL_API and CORAFLOW_LOCAL_USERS are set', () => {
    const base = 'http://127.0.0.1:8099/api/v1';
    const users = 'C:/outside/credentials.json';
    expect(contractRunEnabled({})).toBe(false);
    expect(contractRunEnabled({ CORAFLOW_LOCAL_API: base })).toBe(false);
    expect(contractRunEnabled({ CORAFLOW_LOCAL_USERS: users })).toBe(false);
    expect(contractRunEnabled({ CORAFLOW_LOCAL_API: '', CORAFLOW_LOCAL_USERS: users })).toBe(false);
    expect(contractRunEnabled({ CORAFLOW_LOCAL_API: base, CORAFLOW_LOCAL_USERS: '' })).toBe(false);
    expect(contractRunEnabled({ CORAFLOW_LOCAL_API: base, CORAFLOW_LOCAL_USERS: users })).toBe(true);
  });

  it.each([
    'https://portal.example.test/api/v1',
    'http://127.0.0.1.example.test/api/v1',
    'http://localhost@example.test/api/v1',
    'http://localhost.example.test/api/v1',
    'https://127.0.0.1:8099/api/v1',
    'http://user:secret@127.0.0.1:8099/api/v1',
    'http://10.0.0.5:8099/api/v1',
    'not a url',
    '',
  ])('refuses the base URL %p', (base) => {
    expect(() => assertLocal(base)).toThrow(/only talks to a portal on this machine/);
  });

  it.each(['http://127.0.0.1:8099/api/v1', 'http://localhost:8099/api/v1', 'http://[::1]:8099/api/v1'])('accepts the local base URL %p', (base) => {
    expect(() => assertLocal(base)).not.toThrow();
  });
});
