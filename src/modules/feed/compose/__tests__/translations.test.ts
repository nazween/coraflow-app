/**
 * The memory of Translate (FEED-08), without a screen: one entry per item key, one request per text, and nothing kept across
 * people. The call itself is replaced, so each case says what the server answered.
 */
import { translate } from '../api';
import {
  forgetTranslations,
  hideTranslation,
  needsRequest,
  showTranslation,
  translationOf,
} from '../translations';

jest.mock('../api', () => ({ ...jest.requireActual('../api'), translate: jest.fn() }));

const call = translate as jest.MockedFunction<typeof translate>;
const answer = (text: string) => ({ text, source_language: 'dv', target_language: 'en' });

beforeEach(() => {
  forgetTranslations();
  call.mockReset();
});

describe('showing a translation', () => {
  it('asks once, shows the answer, and says it is not needed to ask again', async () => {
    call.mockResolvedValueOnce(answer('Hello'));
    expect(translationOf('post_1', 'original').status).toBe('idle');
    expect(needsRequest('post_1', 'original')).toBe(true);

    await showTranslation('post_1', 'original');
    expect(translationOf('post_1', 'original')).toMatchObject({ status: 'shown', translated: 'Hello' });
    expect(needsRequest('post_1', 'original')).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('original');
  });

  it('is "loading" while the call is on its way, and a second ask meanwhile sends no second call', async () => {
    let finish: (value: ReturnType<typeof answer>) => void = () => undefined;
    call.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const first = showTranslation('post_1', 'original');
    expect(translationOf('post_1', 'original').status).toBe('loading');
    await showTranslation('post_1', 'original');
    expect(call).toHaveBeenCalledTimes(1);
    finish(answer('Hello'));
    await first;
    expect(translationOf('post_1', 'original').status).toBe('shown');
  });

  it('keeps the translation when it is hidden, and shows it again from memory', async () => {
    call.mockResolvedValueOnce(answer('Hello'));
    await showTranslation('post_1', 'original');
    hideTranslation('post_1', 'original');
    expect(translationOf('post_1', 'original')).toMatchObject({ status: 'hidden', translated: 'Hello' });
    await showTranslation('post_1', 'original');
    expect(translationOf('post_1', 'original')).toMatchObject({ status: 'shown', translated: 'Hello' });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('keeps each item apart', async () => {
    call.mockResolvedValueOnce(answer('One')).mockResolvedValueOnce(answer('Two'));
    await showTranslation('post_1', 'a');
    await showTranslation('post_2', 'b');
    expect(translationOf('post_1', 'a').translated).toBe('One');
    expect(translationOf('post_2', 'b').translated).toBe('Two');
    expect(translationOf('post_3', 'c').status).toBe('idle');
  });

  it('starts again when the text of the item changed (an edit): the old translation is not for it', async () => {
    call.mockResolvedValueOnce(answer('Old')).mockResolvedValueOnce(answer('New'));
    await showTranslation('post_1', 'before the edit');
    expect(translationOf('post_1', 'after the edit').status).toBe('idle');
    await showTranslation('post_1', 'after the edit');
    expect(translationOf('post_1', 'after the edit').translated).toBe('New');
    expect(call).toHaveBeenCalledTimes(2);
  });
});

describe('failing', () => {
  it('is "failed" when the call throws, and the next ask tries again', async () => {
    call.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce(answer('Hello'));
    await showTranslation('post_1', 'original');
    expect(translationOf('post_1', 'original')).toMatchObject({ status: 'failed', translated: null });
    expect(needsRequest('post_1', 'original')).toBe(true);
    await showTranslation('post_1', 'original');
    expect(translationOf('post_1', 'original').status).toBe('shown');
  });

  it('is "failed" when the answer has no translation in it', async () => {
    call.mockResolvedValueOnce(null);
    await showTranslation('post_1', 'original');
    expect(translationOf('post_1', 'original').status).toBe('failed');
  });

  it('does not write an answer that arrives after the person signed out', async () => {
    let finish: (value: ReturnType<typeof answer>) => void = () => undefined;
    call.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const pending = showTranslation('post_1', 'original');
    forgetTranslations();
    finish(answer('Late'));
    await pending;
    expect(translationOf('post_1', 'original').status).toBe('idle');
  });
});

describe('forgetting', () => {
  it('drops every translation (sign-out, end of shift)', async () => {
    call.mockResolvedValueOnce(answer('Hello'));
    await showTranslation('post_1', 'original');
    forgetTranslations();
    expect(translationOf('post_1', 'original').status).toBe('idle');
  });

  it('keeps at most 150 items, the oldest go first', async () => {
    call.mockImplementation(async (text) => answer(`T ${text}`));
    for (let n = 0; n < 152; n += 1) await showTranslation(`post_${n}`, `text ${n}`);
    expect(translationOf('post_0', 'text 0').status).toBe('idle');
    expect(translationOf('post_1', 'text 1').status).toBe('idle');
    expect(translationOf('post_2', 'text 2').status).toBe('shown');
    expect(translationOf('post_151', 'text 151').status).toBe('shown');
  });
});
