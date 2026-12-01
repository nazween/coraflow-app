import { buildPostForm, postPath } from '../api';

const photo = (n: number) => ({ uri: `file:///cache/ImagePicker/photo-${n}.jpg`, name: `photo-${n}.jpg`, type: 'image/jpeg' });
const keysOf = (form: FormData) => [...(form as unknown as { keys(): Iterable<string> }).keys()];
const valueOf = (form: FormData, name: string) => (form as unknown as { get(name: string): unknown }).get(name);

describe('postPath', () => {
  it('is the path of one staff post', () => {
    expect(postPath(12)).toBe('/feed/posts/12');
  });
});

describe('buildPostForm', () => {
  it('carries the text, one media[] part for each photo, and the link', () => {
    const form = buildPostForm({ body: 'Hello team', youtube: 'https://youtu.be/dQw4w9WgXcQ', photos: [photo(1), photo(2)] });
    expect(keysOf(form)).toEqual(['body', 'media[]', 'media[]', 'youtube_url']);
    expect(valueOf(form, 'body')).toBe('Hello team');
    expect(valueOf(form, 'youtube_url')).toBe('https://youtu.be/dQw4w9WgXcQ');
  });

  it('trims the text and the link', () => {
    const form = buildPostForm({ body: '  Hello  \n', youtube: '  https://youtu.be/dQw4w9WgXcQ ', photos: [] });
    expect(valueOf(form, 'body')).toBe('Hello');
    expect(valueOf(form, 'youtube_url')).toBe('https://youtu.be/dQw4w9WgXcQ');
  });

  it('leaves out a blank text and a blank link, so the server sees only what was given', () => {
    expect(keysOf(buildPostForm({ body: '   ', youtube: '', photos: [photo(1)] }))).toEqual(['media[]']);
    expect(keysOf(buildPostForm({ body: 'Words', youtube: '  ', photos: [] }))).toEqual(['body']);
  });

  it('refuses a photo whose address is not a file', () => {
    expect(() => buildPostForm({ body: '', youtube: '', photos: [{ uri: 'https://example.test/a.jpg', type: 'image/jpeg' }] })).toThrow();
  });
});
