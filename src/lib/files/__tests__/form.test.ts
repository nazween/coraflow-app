import { appendFile, toFormFile } from '../form';
import { FileError } from '../types';

describe('toFormFile', () => {
  it('passes a picked file through as {uri, name, type}', () => {
    expect(
      toFormFile({ uri: 'file:///cache/ImageManipulator/a.jpg', name: 'IMG_0001.jpg', type: 'image/jpeg', size: 300 } as never),
    ).toEqual({ uri: 'file:///cache/ImageManipulator/a.jpg', name: 'IMG_0001.jpg', type: 'image/jpeg' });
  });

  it('returns only the three keys React Native reads', () => {
    const file = toFormFile({ uri: 'file:///a.pdf', name: 'a.pdf', type: 'application/pdf', width: 1, extra: 'x' } as never);
    expect(Object.keys(file).sort()).toEqual(['name', 'type', 'uri']);
  });

  it('reads a raw image-picker asset: fileName, and mimeType because its type is only `image`', () => {
    expect(
      toFormFile({ uri: 'file:///cache/ImagePicker/x.jpg', fileName: 'photo one.jpg', type: 'image', mimeType: 'image/jpeg' }),
    ).toEqual({ uri: 'file:///cache/ImagePicker/x.jpg', name: 'photo-one.jpg', type: 'image/jpeg' });
  });

  it('reads a raw document-picker asset', () => {
    expect(toFormFile({ uri: 'file:///cache/DocumentPicker/list.csv', name: 'list.csv', mimeType: 'text/csv' })).toEqual({
      uri: 'file:///cache/DocumentPicker/list.csv',
      name: 'list.csv',
      type: 'text/csv',
    });
  });

  it('turns a bare path into a file:// URI', () => {
    expect(toFormFile({ uri: '/data/user/0/app/cache/a.png', name: 'a.png' })).toEqual({
      uri: 'file:///data/user/0/app/cache/a.png',
      name: 'a.png',
      type: 'image/png',
    });
  });

  it('keeps content:// and ph:// URIs, which React Native reads itself', () => {
    expect(toFormFile({ uri: 'content://media/external/images/media/42', mimeType: 'image/jpeg' })).toEqual({
      uri: 'content://media/external/images/media/42',
      name: '42.jpg',
      type: 'image/jpeg',
    });
    expect(toFormFile({ uri: 'ph://ABC-123/L0/001', name: 'p.heic' }).uri).toBe('ph://ABC-123/L0/001');
  });

  it('cleans the name and falls back to the end of the URI, then to `file`', () => {
    expect(toFormFile({ uri: 'file:///cache/My%20Report%20(1).pdf' })).toEqual({
      uri: 'file:///cache/My%20Report%20(1).pdf',
      name: 'My-Report-1.pdf',
      type: 'application/pdf',
    });
    expect(toFormFile({ uri: 'file:///cache/', name: '' })).toMatchObject({ name: 'file', type: 'application/octet-stream' });
    expect(toFormFile({ uri: 'file:///x', name: '../../evil.pdf' }).name).toBe('evil.pdf');
  });

  it('guesses the type from the name, then falls back to octet-stream', () => {
    expect(toFormFile({ uri: 'file:///a', name: 'sheet.xlsx' }).type).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(toFormFile({ uri: 'file:///a', name: 'blob.bin' }).type).toBe('application/octet-stream');
    expect(toFormFile({ uri: 'file:///a', name: 'a.pdf', type: 'image' }).type).toBe('application/pdf');
  });

  it.each(['', '   ', 'a.jpg', 'relative/path.jpg', 'https://portal.example.test/a.jpg', 'http://x.test/a.jpg', '//host/a.jpg'])(
    'refuses %p as invalid_file',
    (uri) => {
      expect(() => toFormFile({ uri })).toThrow(FileError);
      try {
        toFormFile({ uri });
      } catch (error) {
        expect(error).toMatchObject({ code: 'invalid_file', status: 0 });
      }
    },
  );
});

describe('appendFile', () => {
  it('adds the {uri, name, type} object under the field name', () => {
    const form = { append: jest.fn() } as unknown as FormData;
    appendFile(form, 'photo', { uri: 'file:///cache/a.jpg', name: 'a.jpg', type: 'image/jpeg', size: 10 } as never);
    expect(form.append).toHaveBeenCalledTimes(1);
    expect(form.append).toHaveBeenCalledWith('photo', { uri: 'file:///cache/a.jpg', name: 'a.jpg', type: 'image/jpeg' });
  });

  it('refuses a source it cannot use before touching the form', () => {
    const form = { append: jest.fn() } as unknown as FormData;
    expect(() => appendFile(form, 'photo', { uri: 'nope' })).toThrow(FileError);
    expect(form.append).not.toHaveBeenCalled();
  });
});
