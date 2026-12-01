/**
 * The sentence a person hears when a photo could not be sent (task C-APP-AUD-03). The upload contract (portal audit-files.md, "Errors")
 * asks the app to show the server's sentence about the file, not the envelope's general one, and "That file is too large" when the whole
 * request was over the server's limit.
 */
import { TOO_LARGE_MESSAGE, photoRefusalSentence } from '../photos';

describe('photoRefusalSentence', () => {
  it("says the server's own sentence about the file", () => {
    expect(photoRefusalSentence({ status: 422, code: 'validation_failed', message: 'Please check the form.', fields: { file: ['File too large. Maximum 10MB'] } })).toBe('File too large. Maximum 10MB');
    expect(photoRefusalSentence({ status: 422, code: 'validation_failed', message: 'Please check the form.', fields: { file: ['No file uploaded', 'Second line'] } })).toBe('No file uploaded');
    // The website's sentence may come as one text rather than a list.
    expect(photoRefusalSentence({ status: 422, code: 'validation_failed', message: 'Please check the form.', fields: { file: 'Invalid file type. Allowed: JPG, PNG, GIF, WebP, PDF' } })).toBe(
      'Invalid file type. Allowed: JPG, PNG, GIF, WebP, PDF',
    );
  });

  it('says the file is too large when the whole request was over the limit', () => {
    expect(photoRefusalSentence({ status: 413, code: 'validation_failed', reason: 'too_large', message: 'Please check the form.' })).toBe(TOO_LARGE_MESSAGE);
    expect(TOO_LARGE_MESSAGE).toBe('That file is too large.');
  });

  it("falls back to the error's own sentence when the server said nothing about the file", () => {
    expect(photoRefusalSentence({ status: 403, code: 'forbidden', message: 'Permission denied' })).toBe("You don't have access to this.");
    expect(photoRefusalSentence({ status: 422, code: 'validation_failed', message: 'Something else.', fields: { caption: ['Too long.'] } })).toBe('Something else.');
    expect(photoRefusalSentence({ status: 0, code: 'network' })).not.toBe('');
    expect(photoRefusalSentence({ status: 422, code: 'validation_failed', message: 'Refused.', fields: { file: ['   '] } })).toBe('Refused.');
    expect(photoRefusalSentence(null)).not.toBe('');
    expect(photoRefusalSentence('a text')).not.toBe('');
  });
});
