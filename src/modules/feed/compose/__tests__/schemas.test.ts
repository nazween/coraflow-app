import type { PickedImage } from '@/lib/files';

import {
  BAD_YOUTUBE,
  EMPTY_EDIT,
  MAX_BODY,
  MAX_PHOTOS,
  NOTHING_TO_POST,
  PHOTOS_OR_LINK,
  charactersLeft,
  composeFieldErrors,
  composeSchema,
  counterText,
  editSchema,
  parseReactors,
  parseTranslation,
  youtubeIdOf,
} from '../schemas';

const ID = 'dQw4w9WgXcQ';

function photo(n: number): PickedImage {
  return { uri: `file:///cache/photo-${n}.jpg`, name: `photo-${n}.jpg`, type: 'image/jpeg', size: 1000, width: 800, height: 600 };
}

function issues(values: { body?: string; youtube?: string; photos?: PickedImage[] }) {
  const result = composeSchema.safeParse({ body: '', youtube: '', photos: [], ...values });
  return result.success ? [] : result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

describe('youtubeIdOf', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`],
    [`https://youtube.com/watch?v=${ID}&t=30s`],
    [`https://www.youtube.com/watch?feature=share&v=${ID}`],
    [`https://m.youtube.com/watch?v=${ID}`],
    [`https://music.youtube.com/watch?v=${ID}`],
    [`https://youtu.be/${ID}`],
    [`https://youtu.be/${ID}?si=abc`],
    [`https://www.youtube.com/embed/${ID}`],
    [`https://www.youtube.com/shorts/${ID}`],
    [`youtube.com/watch?v=${ID}`],
    [`  https://youtu.be/${ID}  `],
  ])('finds the video in %s', (address) => {
    expect(youtubeIdOf(address)).toBe(ID);
  });

  it.each([
    [''],
    ['   '],
    ['hello'],
    ['https://example.com/watch?v=dQw4w9WgXcQ'],
    ['https://www.youtube.com/'],
    ['https://www.youtube.com/@some-channel'],
    ['https://www.youtube.com/watch?v=short'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ and more'],
    ['https://youtu.be/'],
    ['https://notyoutube.com/watch?v=dQw4w9WgXcQ'],
    // The server's embed pattern is youtube.com/embed/, which the no-cookie host does not match.
    [`https://www.youtube-nocookie.com/embed/${ID}`],
  ])('refuses %p', (address) => {
    expect(youtubeIdOf(address)).toBeNull();
  });
});

describe('the rule of a new post', () => {
  it('takes text alone, a photo alone, or a link alone', () => {
    expect(issues({ body: 'Hello team' })).toEqual([]);
    expect(issues({ photos: [photo(1)] })).toEqual([]);
    expect(issues({ youtube: `https://youtu.be/${ID}` })).toEqual([]);
  });

  it('refuses a post with nothing in it, and a post of blanks, under the text box', () => {
    expect(issues({})).toEqual([{ path: 'body', message: NOTHING_TO_POST }]);
    expect(issues({ body: '   \n ', youtube: '  ' })).toEqual([{ path: 'body', message: NOTHING_TO_POST }]);
  });

  it('keeps the text to 5000 characters', () => {
    expect(issues({ body: 'a'.repeat(MAX_BODY) })).toEqual([]);
    expect(issues({ body: 'a'.repeat(MAX_BODY + 1) })).toEqual([{ path: 'body', message: `Keep it under ${MAX_BODY} characters.` }]);
  });

  it('takes at most 10 photos', () => {
    const ten = Array.from({ length: MAX_PHOTOS }, (_, n) => photo(n));
    expect(issues({ photos: ten })).toEqual([]);
    expect(issues({ photos: [...ten, photo(11)] })).toEqual([{ path: 'photos', message: `Add up to ${MAX_PHOTOS} photos.` }]);
  });

  it('says a link that is not a YouTube address is not one, even when there is text', () => {
    expect(issues({ body: 'Hello', youtube: 'https://example.com/video' })).toEqual([{ path: 'youtube', message: BAD_YOUTUBE }]);
  });

  it('does not say "nothing to post" when only the link is wrong: the link is the problem', () => {
    expect(issues({ youtube: 'nonsense' })).toEqual([{ path: 'youtube', message: BAD_YOUTUBE }]);
  });

  it('refuses photos and a link together, under the link (the server would keep the link and drop the photos)', () => {
    expect(issues({ body: 'Hello', youtube: `https://youtu.be/${ID}`, photos: [photo(1)] })).toEqual([{ path: 'youtube', message: PHOTOS_OR_LINK }]);
    // A blank link with photos is fine; a wrong link says the link is wrong first.
    expect(issues({ youtube: '   ', photos: [photo(1)] })).toEqual([]);
    expect(issues({ youtube: 'nonsense', photos: [photo(1)] })).toEqual([{ path: 'youtube', message: BAD_YOUTUBE }]);
  });
});

describe('the rule of an edit', () => {
  it('trims the text', () => {
    expect(editSchema.parse({ body: '  new words \n' })).toEqual({ body: 'new words' });
  });

  it('refuses an empty text and a text over the limit', () => {
    const empty = editSchema.safeParse({ body: '   ' });
    expect(empty.success ? [] : empty.error.issues.map((issue) => issue.message)).toEqual([EMPTY_EDIT]);
    expect(editSchema.safeParse({ body: 'a'.repeat(MAX_BODY + 1) }).success).toBe(false);
    expect(editSchema.safeParse({ body: 'a'.repeat(MAX_BODY) }).success).toBe(true);
  });
});

describe('the counter', () => {
  it('shows only near the limit', () => {
    expect(charactersLeft('a'.repeat(4000))).toBeNull();
    expect(charactersLeft('a'.repeat(4499))).toBeNull();
    expect(charactersLeft('a'.repeat(4500))).toBe(500);
    expect(charactersLeft('a'.repeat(4999))).toBe(1);
    expect(charactersLeft('a'.repeat(5000))).toBe(0);
  });

  it('says it in words', () => {
    expect(counterText(120)).toBe('120 characters left');
    expect(counterText(1)).toBe('1 character left');
    expect(counterText(0)).toBe('0 characters left');
  });
});

describe('the server field errors of a new post', () => {
  it('maps body, youtube_url and every media key onto the sheet', () => {
    expect(
      composeFieldErrors({
        body: ['The body is too long.'],
        youtube_url: ['Not a valid YouTube link.'],
        'media.2': ['The photo must be an image.'],
        media: ['You can add up to 10 photos.'],
      }),
    ).toEqual({ body: 'The body is too long.', youtube: 'Not a valid YouTube link.', photos: 'The photo must be an image.' });
  });

  it('puts a field it does not know above the button, and ignores empty messages', () => {
    expect(composeFieldErrors({ something: ['Odd.'], body: [] })).toEqual({ form: 'Odd.' });
    expect(composeFieldErrors(undefined)).toEqual({});
  });
});

describe('parseReactors', () => {
  it('reads the people, with a quiet default for a missing name', () => {
    const rows = parseReactors([
      { person: { id: 901, staff_id: 'TEST0901', name: ' Test Person 01 ', avatar_url: 'https://example.test/a.jpg', department: 'Test Department' }, reacted_at: '2026-11-22T08:10:00+05:00' },
      { person: { id: 902, staff_id: null, name: '', avatar_url: 'javascript:alert(1)', department: null }, reacted_at: null },
    ]);
    expect(rows).toEqual([
      { id: 901, staff_id: 'TEST0901', name: 'Test Person 01', avatar_url: 'https://example.test/a.jpg', department: 'Test Department', reacted_at: '2026-11-22T08:10:00+05:00' },
      { id: 902, staff_id: null, name: 'A colleague', avatar_url: null, department: null, reacted_at: null },
    ]);
  });

  it('leaves out a row that has no person or no id, and fails on an answer that is not a list', () => {
    expect(parseReactors([{ reacted_at: 'x' }, { person: { name: 'No id' } }, null, 'text'])).toEqual([]);
    expect(() => parseReactors({ data: [] })).toThrow(TypeError);
  });
});

describe('parseTranslation', () => {
  it('reads the translated text and the languages', () => {
    expect(parseTranslation({ translated_text: ' Hello ', source_language: 'dv', target_language: 'en' })).toEqual({
      text: 'Hello',
      source_language: 'dv',
      target_language: 'en',
    });
  });

  it('is null for an answer with no text', () => {
    expect(parseTranslation({ translated_text: '  ' })).toBeNull();
    expect(parseTranslation({})).toBeNull();
    expect(parseTranslation(null)).toBeNull();
    expect(parseTranslation('Hello')).toBeNull();
  });
});
