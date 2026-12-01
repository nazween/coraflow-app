import { discardPicked, pickDocument, FileError } from '@/lib/files';

import { IMPORT_MAX_BYTES, WRONG_TYPE_MESSAGE, chooseImportFile, importFileProblem } from '../importFile';

jest.mock('@/lib/files', () => ({
  ...jest.requireActual('@/lib/files'),
  pickDocument: jest.fn(),
  discardPicked: jest.fn(),
}));

const pick = pickDocument as jest.MockedFunction<typeof pickDocument>;

beforeEach(() => {
  pick.mockReset();
  (discardPicked as jest.Mock).mockReset();
});

describe('importFileProblem', () => {
  it('takes CSV, text and Excel files, whatever the case of the ending', () => {
    for (const name of ['activities.csv', 'Activities.CSV', 'list.txt', 'plan.xlsx', 'old.XLS']) {
      expect(importFileProblem({ name, size: 1000 })).toBeNull();
    }
  });

  it('refuses every other kind of file, and a file with no ending', () => {
    for (const name of ['photo.jpg', 'plan.pdf', 'plan.xlsm', 'csv', 'plan.csv.exe', '']) {
      expect(importFileProblem({ name, size: 1000 })).toBe(WRONG_TYPE_MESSAGE);
    }
  });

  it('refuses a file above 20 MB, and takes one of exactly 20 MB', () => {
    expect(IMPORT_MAX_BYTES).toBe(20 * 1024 * 1024);
    expect(importFileProblem({ name: 'big.csv', size: IMPORT_MAX_BYTES })).toBeNull();
    expect(importFileProblem({ name: 'big.csv', size: IMPORT_MAX_BYTES + 1 })).toMatch(/too large .* The limit is 20\.0 MB/);
  });
});

describe('chooseImportFile', () => {
  it('opens the picker for spreadsheets with the 20 MB limit, and gives the file back', async () => {
    pick.mockResolvedValue({ uri: 'file:///cache/a.csv', name: 'a.csv', type: 'text/csv', size: 120 });
    const chosen = await chooseImportFile();
    expect(chosen).toEqual({ file: { uri: 'file:///cache/a.csv', name: 'a.csv', type: 'text/csv', size: 120 } });
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ maxBytes: IMPORT_MAX_BYTES, types: expect.arrayContaining(['text/csv', 'application/vnd.ms-excel']) }));
  });

  it('says nothing when the person closes the picker', async () => {
    pick.mockResolvedValue({ canceled: true });
    expect(await chooseImportFile()).toEqual({ canceled: true });
  });

  it('refuses a file of another type and deletes the copy', async () => {
    pick.mockResolvedValue({ uri: 'file:///cache/photo.jpg', name: 'photo.jpg', type: 'image/jpeg', size: 500 });
    expect(await chooseImportFile()).toEqual({ problem: WRONG_TYPE_MESSAGE });
    expect(discardPicked).toHaveBeenCalledWith('file:///cache/photo.jpg');
  });

  it('refuses a file the picker found too large, with the picker\'s own sentence', async () => {
    pick.mockRejectedValue(new FileError({ status: 0, code: 'file_too_large', message: 'That file is too large (21.0 MB). The limit is 20.0 MB. Choose a smaller one.' }));
    expect(await chooseImportFile()).toEqual({ problem: 'That file is too large (21.0 MB). The limit is 20.0 MB. Choose a smaller one.' });
  });

  it('checks the size itself when the picker let a large file through', async () => {
    pick.mockResolvedValue({ uri: 'file:///cache/big.csv', name: 'big.csv', type: 'text/csv', size: IMPORT_MAX_BYTES + 10 });
    const chosen = await chooseImportFile();
    expect(chosen).toMatchObject({ problem: expect.stringContaining('too large') });
    expect(discardPicked).toHaveBeenCalledWith('file:///cache/big.csv');
  });
});
