import { Platform } from 'react-native';

import { env } from '@/env';

import { clearDownloads } from '../cleanup';
import { configureFiles, downloadAndShare, resolveDownloadUrl, type DownloadAndShareOptions } from '../download';
import { FileError } from '../types';
import { createMemoryFs, MEMORY_DOWNLOADS, type MemoryFs } from '../testing/memoryFs';

const BASE = 'https://portal.example.test/api/v1';
const PDF = 'application/pdf';

let fs: MemoryFs;
let sharing: { isAvailableAsync: jest.Mock; shareAsync: jest.Mock };

function run(overrides: Partial<DownloadAndShareOptions> = {}) {
  return downloadAndShare({
    url: `${BASE}/gate-passes/7/pdf`,
    fileName: 'gate-pass-7.pdf',
    mime: PDF,
    getToken: () => 'tok-TEST0001',
    baseUrl: BASE,
    fs,
    sharing,
    ...overrides,
  });
}

async function failure(overrides: Partial<DownloadAndShareOptions> = {}): Promise<FileError> {
  try {
    await run(overrides);
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error('expected the download to fail');
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** An answer that stays open until release() is called, like a slow connection. */
function hold(fsToHold: MemoryFs, writePartial = false) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  fsToHold.answers.push(async (request) => {
    if (writePartial) fsToHold.files.set(request.uri, 'partial');
    await gate;
    return { status: 200 };
  });
  return release;
}

beforeEach(() => {
  fs = createMemoryFs();
  sharing = { isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => undefined) };
});

afterEach(() => {
  clearDownloads(fs);
  configureFiles({ onUnauthorized: undefined, headers: undefined });
  jest.useRealTimers();
});

describe('downloadAndShare', () => {
  it('downloads with the bearer into the cache downloads folder, shares it, then deletes it', async () => {
    let sharedWhileOnDisk = false;
    sharing.shareAsync.mockImplementation(async (uri: string) => {
      sharedWhileOnDisk = fs.files.has(uri);
    });

    const result = await run({ title: 'Gate pass' });

    expect(result).toEqual({ shared: true, fileName: 'gate-pass-7.pdf' });
    expect(fs.requests).toHaveLength(1);
    const request = fs.requests[0];
    expect(request.url).toBe(`${BASE}/gate-passes/7/pdf`);
    expect(request.headers.Authorization).toBe('Bearer tok-TEST0001');
    expect(request.headers.Accept).toBe('application/pdf, application/json');
    expect(request.uri).toBe(`${MEMORY_DOWNLOADS}gate-pass-7.pdf`);
    expect(request.uri.startsWith('file:///mock/cache/')).toBe(true);

    expect(sharing.shareAsync).toHaveBeenCalledWith(request.uri, {
      mimeType: PDF,
      UTI: 'com.adobe.pdf',
      dialogTitle: 'Gate pass',
    });
    expect(sharedWhileOnDisk).toBe(true);
    expect(fs.files.size).toBe(0);
  });

  it('accepts an async token source and sends extra headers, but never lets them replace ours', async () => {
    await run({
      getToken: async () => 'tok-async',
      headers: { 'X-App-Version': '3.0.0', Authorization: 'Bearer other', Accept: 'text/html' },
    });
    const headers = fs.requests[0].headers;
    expect(headers.Authorization).toBe('Bearer tok-async');
    expect(headers.Accept).toBe('application/pdf, application/json');
    expect(headers['X-App-Version']).toBe('3.0.0');
  });

  it('drops a caller Authorization or Accept header in any case', async () => {
    await run({ headers: { authorization: 'Bearer other', ACCEPT: 'text/html', 'X-Device-Id': 'dev-TEST0001' } });
    expect(fs.requests[0].headers).toEqual({
      'X-Device-Id': 'dev-TEST0001',
      Accept: 'application/pdf, application/json',
      Authorization: 'Bearer tok-TEST0001',
    });
  });

  it('sends no Authorization header when signed out and lets the server decide', async () => {
    await run({ getToken: () => null, headers: { Authorization: 'Bearer stale' } });
    expect(fs.requests[0].headers.Authorization).toBeUndefined();
    expect(Object.keys(fs.requests[0].headers).map((name) => name.toLowerCase())).not.toContain('authorization');
  });

  it('sends the default headers set by the shell, which a caller header can replace', async () => {
    configureFiles({
      headers: () => ({ 'User-Agent': 'CoraFlowSignin/3 test', 'X-App-Version': '3.0.0', authorization: 'Bearer no' }),
    });
    await run({ headers: { 'x-app-version': '3.0.1' } });
    expect(fs.requests[0].headers).toEqual({
      'User-Agent': 'CoraFlowSignin/3 test',
      'x-app-version': '3.0.1',
      Accept: 'application/pdf, application/json',
      Authorization: 'Bearer tok-TEST0001',
    });

    configureFiles({ headers: { 'X-App-Version': '3.0.2' } });
    await run();
    expect(fs.requests[1].headers['X-App-Version']).toBe('3.0.2');
  });

  it('still downloads when the default headers function throws', async () => {
    configureFiles({
      headers: () => {
        throw new Error('no device id yet');
      },
    });
    const result = await run();
    expect(result.shared).toBe(true);
  });

  it('reports progress as a fraction', async () => {
    const onProgress = jest.fn();
    await run({ onProgress });
    expect(onProgress).toHaveBeenCalledWith({ bytesWritten: 10, totalBytes: 10, fraction: 1 });
  });

  it('reports an unknown size as a null fraction', async () => {
    fs.answers.push(async (request) => {
      request.onProgress?.({ bytesWritten: 5, totalBytes: -1 });
      return { status: 200 };
    });
    const onProgress = jest.fn();
    await run({ onProgress });
    expect(onProgress).toHaveBeenCalledWith({ bytesWritten: 5, totalBytes: -1, fraction: null });
  });

  describe('file names', () => {
    it('cleans the name and adds the extension of the type', async () => {
      await run({ fileName: '../Gate pass #7 (final)', mime: PDF });
      expect(fs.requests[0].uri).toBe(`${MEMORY_DOWNLOADS}Gate-pass-7-final.pdf`);
    });

    it('numbers a name that another download of this run still holds', async () => {
      const release = hold(fs);
      const first = run();
      await flush();
      const second = run();
      await flush();
      release();
      const [a, b] = await Promise.all([first, second]);
      expect(a.fileName).toBe('gate-pass-7.pdf');
      expect(b.fileName).toBe('gate-pass-7-2.pdf');
    });

    it('compares names without regard to case', async () => {
      const release = hold(fs);
      const first = run({ fileName: 'a.pdf' });
      await flush();
      const second = run({ fileName: 'A.PDF' });
      await flush();
      release();
      const results = await Promise.all([first, second]);
      expect(results.map((r) => r.fileName)).toEqual(['a.pdf', 'A-2.pdf']);
    });
  });

  describe('cleaning up', () => {
    it('deletes leftovers of an earlier run before it starts', async () => {
      fs.ensureDir(MEMORY_DOWNLOADS);
      fs.files.set(`${MEMORY_DOWNLOADS}old-report.xlsx`, 'old');
      await run();
      expect(fs.files.size).toBe(0);
      expect(fs.requests[0].uri).toBe(`${MEMORY_DOWNLOADS}gate-pass-7.pdf`);
    });

    it('does not delete a file that another download is still writing', async () => {
      const release = hold(fs, true);
      const first = run({ fileName: 'first.pdf' });
      await flush();
      fs.answers.push({ status: 200 });
      const second = run({ fileName: 'second.pdf' });
      await flush();
      await second;
      expect(fs.files.has(`${MEMORY_DOWNLOADS}first.pdf`)).toBe(true);
      release();
      await first;
      expect(fs.files.size).toBe(0);
    });

    it('keeps the file for a grace period on Android, so the chosen app can finish reading it', async () => {
      jest.useFakeTimers();
      const platform = jest.replaceProperty(Platform, 'OS', 'android');
      try {
        const result = await run();
        expect(result.shared).toBe(true);
        expect(fs.files.has(`${MEMORY_DOWNLOADS}gate-pass-7.pdf`)).toBe(true);
        jest.advanceTimersByTime(119_000);
        expect(fs.files.size).toBe(1);
        jest.advanceTimersByTime(2_000);
        expect(fs.files.size).toBe(0);
      } finally {
        platform.restore();
      }
    });

    it('the wipe cancels a pending delayed delete and removes the file at once', async () => {
      jest.useFakeTimers();
      await run({ deleteDelayMs: 60_000 });
      expect(fs.files.size).toBe(1);
      clearDownloads(fs);
      expect(fs.files.size).toBe(0);
      // A second download of the same name is not renamed: the reservation went with the wipe.
      await run({ deleteDelayMs: 0 });
      expect(fs.requests[1].uri).toBe(`${MEMORY_DOWNLOADS}gate-pass-7.pdf`);
    });

    it('deletes the file and shares nothing when the phone has no share sheet', async () => {
      sharing.isAvailableAsync.mockResolvedValue(false);
      const result = await run();
      expect(result).toEqual({ shared: false, fileName: 'gate-pass-7.pdf' });
      expect(sharing.shareAsync).not.toHaveBeenCalled();
      expect(fs.files.size).toBe(0);
    });

    it('deletes the file and throws share_failed when the share sheet cannot open', async () => {
      sharing.shareAsync.mockRejectedValue(new Error('SharingFailed: native detail'));
      const error = await failure();
      expect(error.code).toBe('share_failed');
      expect(error.message).not.toContain('native detail');
      expect(fs.files.size).toBe(0);
    });

    it('never gives the next person the URI of a download that was still running at the wipe', async () => {
      const release = hold(fs);
      const first = run({ fileName: 'report.pdf' });
      await flush();
      const firstRequest = fs.requests[0];
      clearDownloads(fs);
      // The wipe cancels the transfer.
      expect(firstRequest.signal?.aborted).toBe(true);

      fs.answers.push({ status: 200, body: 'second person' });
      let sharedUri = '';
      sharing.shareAsync.mockImplementation(async (uri: string) => {
        sharedUri = uri;
      });
      const second = await run({ fileName: 'report.pdf', deleteDelayMs: 60_000 });
      expect(second).toEqual({ shared: true, fileName: 'report-2.pdf' });
      expect(sharedUri).toBe(`${MEMORY_DOWNLOADS}report-2.pdf`);
      expect(sharedUri).not.toBe(firstRequest.uri);

      // The old transfer answers late: its file is thrown away, the second person's file is untouched.
      release();
      await expect(first).rejects.toMatchObject({ code: 'aborted' });
      expect(sharing.shareAsync).toHaveBeenCalledTimes(1);
      expect(fs.files.get(sharedUri)).toBe('second person');
      expect(fs.files.has(firstRequest.uri)).toBe(false);
    });

    it('discards the file and shares nothing when the person signs out while it downloads', async () => {
      fs.answers.push(async () => {
        clearDownloads(fs);
        return { status: 200 };
      });
      const error = await failure();
      expect(error.code).toBe('aborted');
      expect(sharing.shareAsync).not.toHaveBeenCalled();
      expect(fs.files.size).toBe(0);
    });
  });

  describe('failed answers', () => {
    it('surfaces the server error envelope as {status, code, message}', async () => {
      fs.answers.push({
        status: 403,
        body: JSON.stringify({ error: { code: 'forbidden', message: "Your role can't export this report." } }),
      });
      const error = await failure();
      expect(error.status).toBe(403);
      expect(error.code).toBe('forbidden');
      expect(error.message).toBe("Your role can't export this report.");
      expect(error.isForbidden()).toBe(true);
      expect(error.name).toBe('ApiError');
      expect(sharing.shareAsync).not.toHaveBeenCalled();
      expect(fs.files.size).toBe(0);
    });

    it('keeps fields, reason, retry-after and extra keys of the envelope', async () => {
      fs.answers.push({
        status: 422,
        headers: { 'retry-after': '7' },
        body: JSON.stringify({
          error: {
            code: 'validation_failed',
            message: 'Check the dates.',
            fields: { from: ['The from date is required.'] },
            reason: 'range',
            tries_left: 2,
          },
        }),
      });
      const error = await failure();
      expect(error.status).toBe(422);
      expect(error.isValidation()).toBe(true);
      expect(error.fieldError('from')).toBe('The from date is required.');
      expect(error.reason).toBe('range');
      expect(error.retryAfter).toBe(7);
      expect(error.extra).toEqual({ tries_left: 2 });
    });

    it('reads Retry-After whatever the case of the header name', async () => {
      fs.answers.push({
        status: 429,
        headers: { 'Retry-After': '30' },
        body: JSON.stringify({ error: { code: 'rate_limited', message: 'Slow down.' } }),
      });
      const error = await failure();
      expect(error.retryAfter).toBe(30);
      expect(error.isRetryable()).toBe(true);
    });

    it.each([
      [404, 'not_found', "We couldn't find that file."],
      [403, 'forbidden', "You don't have access to this file."],
      [401, 'unauthenticated', 'Please sign in again.'],
      [503, 'busy', 'The portal is busy. Try again in a moment.'],
      [500, 'server_error', 'The download failed. Try again.'],
    ])('gives a %i with a body that is not the envelope the code and sentence of the plan', async (status, code, message) => {
      fs.answers.push({ status, body: '<html><body>Bad gateway</body></html>' });
      const error = await failure();
      expect(error.status).toBe(status);
      expect(error.code).toBe(code);
      expect(error.message).toBe(message);
      expect(error.message).not.toContain('html');
    });

    it('uses a plain `message` key when the body is JSON but not the envelope', async () => {
      fs.answers.push({ status: 404, body: JSON.stringify({ message: 'No query results.' }) });
      const error = await failure();
      expect(error.code).toBe('not_found');
      expect(error.message).toBe('No query results.');
    });

    it('does not read a huge error body', async () => {
      fs.answers.push({ status: 500, body: 'x'.repeat(70 * 1024) });
      const error = await failure();
      expect(error.code).toBe('server_error');
      expect(error.message).toBe('The download failed. Try again.');
    });

    it('calls onUnauthorized once on a 401 and still throws the error', async () => {
      const onUnauthorized = jest.fn();
      configureFiles({ onUnauthorized });
      fs.answers.push({
        status: 401,
        body: JSON.stringify({ error: { code: 'account_inactive', message: 'This account is switched off.' } }),
      });
      const error = await failure();
      expect(error.code).toBe('account_inactive');
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
      expect(onUnauthorized).toHaveBeenCalledWith(error);
    });

    it('is not hidden by an onUnauthorized hook that throws', async () => {
      configureFiles({
        onUnauthorized: () => {
          throw new Error('hook broke');
        },
      });
      fs.answers.push({ status: 401 });
      const error = await failure();
      expect(error.status).toBe(401);
    });

    it('does not call onUnauthorized for other statuses', async () => {
      const onUnauthorized = jest.fn();
      configureFiles({ onUnauthorized });
      fs.answers.push({ status: 403 });
      await failure();
      expect(onUnauthorized).not.toHaveBeenCalled();
    });

    it('treats a redirect or informational status as a failure, not as a file', async () => {
      fs.answers.push({ status: 302, body: '' });
      const error = await failure();
      expect(error.status).toBe(302);
      expect(sharing.shareAsync).not.toHaveBeenCalled();
    });
  });

  describe('no answer', () => {
    it('throws storage_failed, without a request, when the downloads folder cannot be made', async () => {
      fs.ensureDir = () => {
        throw new Error('ENOSPC native detail');
      };
      const error = await failure();
      expect(error.code).toBe('storage_failed');
      expect(error.message).not.toContain('ENOSPC');
      expect(fs.requests).toHaveLength(0);
    });

    it('throws code network when the connection fails, and frees the name', async () => {
      fs.answers.push({ status: 0, fail: new Error('Network request failed: native detail') });
      const error = await failure();
      expect(error.status).toBe(0);
      expect(error.code).toBe('network');
      expect(error.isNetwork()).toBe(true);
      expect(error.message).toBe('No connection. Check your network and try again.');
      expect(error.message).not.toContain('native detail');
      expect(fs.files.size).toBe(0);

      fs.answers.push({ status: 200 });
      await run();
      expect(fs.requests[1].uri).toBe(`${MEMORY_DOWNLOADS}gate-pass-7.pdf`);
    });

    it('throws aborted when the signal is already aborted, without a request or a token read', async () => {
      const controller = new AbortController();
      controller.abort();
      const getToken = jest.fn(() => 'tok');
      const error = await failure({ signal: controller.signal, getToken });
      expect(error.code).toBe('aborted');
      expect(error.isAborted()).toBe(true);
      expect(fs.requests).toHaveLength(0);
      expect(getToken).not.toHaveBeenCalled();
    });

    it('throws aborted when the signal fires during the download', async () => {
      const controller = new AbortController();
      fs.answers.push(async () => {
        controller.abort();
        throw new Error('cancelled natively');
      });
      const error = await failure({ signal: controller.signal });
      expect(error.code).toBe('aborted');
      expect(fs.files.size).toBe(0);
    });

    it('cancels the transfer when the signal of the caller fires', async () => {
      const controller = new AbortController();
      let seen: AbortSignal | undefined;
      fs.answers.push(async (request) => {
        seen = request.signal;
        expect(seen?.aborted).toBe(false);
        controller.abort();
        return { status: 200 };
      });
      const error = await failure({ signal: controller.signal });
      expect(seen?.aborted).toBe(true);
      expect(error.code).toBe('aborted');
      expect(sharing.shareAsync).not.toHaveBeenCalled();
    });
  });

  describe('where the bearer may go', () => {
    it('resolves a path against the base URL', async () => {
      await run({ url: '/reports/arrivals/export?date=2026-11-08&format=xlsx', fileName: 'arrivals.xlsx' });
      expect(fs.requests[0].url).toBe(`${BASE}/reports/arrivals/export?date=2026-11-08&format=xlsx`);
    });

    it('refuses another host before the token is read or anything is requested', async () => {
      const getToken = jest.fn(() => 'tok');
      for (const url of [
        'https://evil.example.test/steal.pdf',
        'https://portal.example.test.evil.test/x',
        'https://portal.example.test@evil.test/x',
        'http://portal.example.test/api/v1/x',
        '//evil.example.test/x',
        'ftp://portal.example.test/x',
        'https://portal.example.test\\@evil.test/x',
        'https://portal.example.test/a b',
        'portal.example.test/x',
        '',
      ]) {
        const error = await failure({ url, getToken });
        expect(error.code).toBe('invalid_url');
      }
      expect(getToken).not.toHaveBeenCalled();
      expect(fs.requests).toHaveLength(0);
    });

    it('compares the origin without regard to case', () => {
      expect(resolveDownloadUrl('HTTPS://PORTAL.EXAMPLE.TEST/api/v1/x', BASE)).toBe('HTTPS://PORTAL.EXAMPLE.TEST/api/v1/x');
    });

    it('trusts the app API and web bases when no base URL is given', async () => {
      await run({ baseUrl: undefined, url: `${env.apiBase}/x/pdf` });
      expect(fs.requests[0].url).toBe(`${env.apiBase}/x/pdf`);
      await run({ baseUrl: undefined, url: '/y/pdf' });
      expect(fs.requests[1].url).toBe(`${env.apiBase}/y/pdf`);
      const error = await failure({ baseUrl: undefined, url: 'https://elsewhere.example.test/z.pdf' });
      expect(error.code).toBe('invalid_url');
    });
  });
});
