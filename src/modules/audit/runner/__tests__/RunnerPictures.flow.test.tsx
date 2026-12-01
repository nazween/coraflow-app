/**
 * The pictures of the runner (owner report after build 207: the MOD photos did not show). The portal serves its files to signed-in
 * people only, and the audit answers `file_path` as a path on the portal (`audit/photos/inspections/x.jpg`) or, sometimes, as an
 * address on another host (an ibb.co upload). The photos of a question, the mark-up of a photo and the signature must load with the
 * person's bearer when they are on the portal, and with no header at all when they are not.
 */
import { fireEvent, screen } from '@testing-library/react-native';

import { env } from '@/env';

import type { Row } from '../../core/testing/portal';
import { renderAnnotated } from '../annotation';
import { INSPECTION_ID, QUESTIONS, unanswered } from '../testing/fixtures';
import { openRunner } from '../testing/open';

const HIDDEN = { includeHiddenElements: true } as const;

/** The sections with one question only, in the Room section, changed by `extra`. */
function only(id: number, extra: Row = {}): Row[] {
  const question = QUESTIONS.find((item) => item.id === id);
  if (!question) throw new Error('no such question');
  return [{ id: 11, template_id: 1, name: 'Room', sort_order: 1, repeat_enabled: 0, questions: [{ ...unanswered(question), ...extra }] }];
}

const photo = (id: number, filePath: string): Row => ({ id, answer_id: null, inspection_id: INSPECTION_ID, question_id: 110, file_path: filePath, caption: null });

describe('a photo of a question', () => {
  it('whose file_path is a path on the portal loads from the portal with the Authorization header', async () => {
    const { app } = await openRunner({ over: { sections: only(110, { photos: [photo(50, 'audit/photos/inspections/minibar.jpg')] }) } });
    const image = await screen.findByTestId('audit-question-evidence-area-photo-image', HIDDEN);
    expect(image.props.source).toEqual({
      uri: `${env.webBase}/audit/photos/inspections/minibar.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
  });

  it('on another host (ibb.co) loads as it is, with no header', async () => {
    await openRunner({ over: { sections: only(110, { photos: [photo(51, 'https://i.ibb.co/abc123/minibar.jpg')] }) } });
    const image = await screen.findByTestId('audit-question-evidence-area-photo-image', HIDDEN);
    expect(image.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/minibar.jpg' });
  });

  it('is loaded with the bearer in the mark-up sheet too, from the same path', async () => {
    const { app } = await openRunner({ over: { sections: only(110, { photos: [photo(50, '/audit/photos/inspections/minibar.jpg')] }) } });
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-photo-open'));
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-viewer-annotate'));
    const image = await screen.findByTestId('audit-annotator-photo', HIDDEN);
    expect(image.props.source).toEqual({
      uri: `${env.webBase}/audit/photos/inspections/minibar.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
  });
});

describe('a signature of the inspection', () => {
  it('whose file_path is a path on the portal loads from the portal with the Authorization header', async () => {
    const signature = { id: 5, inspection_id: INSPECTION_ID, signer_name: 'Test Inspector', signer_role: 'Inspector', file_path: 'audit/signatures/sig.png', signed_at: '2026-11-24 10:15:00' };
    const { app } = await openRunner({ over: { sections: only(111), signatures: [signature] } });
    const image = await screen.findByTestId('audit-question-signature-image', HIDDEN);
    expect(image.props.source).toEqual({
      uri: `${env.webBase}/audit/signatures/sig.png`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
  });
});

describe('the picture that goes with the red marker', () => {
  const view = { width: 100, height: 100 };
  const size = { width: 100, height: 100 };
  const original = globalThis.fetch;
  let fetched: jest.Mock;

  beforeEach(() => {
    // A refusal is enough: the test is about what is asked for, not about drawing.
    fetched = jest.fn(async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }));
    globalThis.fetch = fetched as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = original;
  });

  it('reads the photo again from the portal with the bearer, from a path on the portal', async () => {
    const { app } = await openRunner({ over: { sections: only(110) } });
    fetched.mockClear();
    await expect(renderAnnotated('audit/photos/inspections/minibar.jpg', [], view, size)).rejects.toThrow();
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0] as [string, { headers?: Record<string, string> } | undefined];
    expect(url).toBe(`${env.webBase}/audit/photos/inspections/minibar.jpg`);
    expect(init?.headers?.Authorization).toBe(`Bearer ${app.token}`);
  });

  it('asks another host for the photo with no header, and a local file as it is', async () => {
    await expect(renderAnnotated('https://i.ibb.co/abc123/minibar.jpg', [], view, size)).rejects.toThrow();
    await expect(renderAnnotated('file:///cache/minibar.jpg', [], view, size)).rejects.toThrow();
    expect(fetched.mock.calls.map((call) => call[0])).toEqual(['https://i.ibb.co/abc123/minibar.jpg', 'file:///cache/minibar.jpg']);
    for (const call of fetched.mock.calls) expect(call[1]).toBeUndefined();
  });
});
