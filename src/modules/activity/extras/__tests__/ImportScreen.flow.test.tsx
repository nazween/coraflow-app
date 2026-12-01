import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ApiError } from '@/lib/api';
import { FileError, downloadAndShare, pickDocument } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import manifest from '../../module';
import { resetOutboxState } from '../../outbox';
import { resetSlots } from '../../slots';
import { pinToday, unpinToday } from '../../testing/clock';
import { IMPORT_COLUMNS, IMPORTED_MESSAGE, uploadFailure, ImportScreen } from '../screens/ImportScreen';
import { WRONG_TYPE_MESSAGE } from '../importFile';
import { MANAGE_CAPS, READ_CAPS, installImportRoutes } from '../testing/fixtures';

jest.mock('@/lib/files', () => ({
  ...jest.requireActual('@/lib/files'),
  pickDocument: jest.fn(),
  downloadAndShare: jest.fn(),
  discardPicked: jest.fn(),
}));

const pick = pickDocument as jest.MockedFunction<typeof pickDocument>;
const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetSlots();
  resetToasts();
  pick.mockReset();
  download.mockReset();
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const manifests = [manifest];
const IMPORT = 'POST /activities/import';
const FILE = { uri: 'file:///cache/activities.csv', name: 'activities.csv', type: 'text/csv', size: 640 };

async function open(server: FakeServer, options: { caps?: string[]; session?: 'hod' | 'employee' } = {}) {
  return renderWithApp(<ImportScreen />, { session: options.session ?? 'hod', caps: options.caps ?? MANAGE_CAPS, server, manifests });
}

async function chooseFile(file: Awaited<ReturnType<typeof pickDocument>> = FILE) {
  pick.mockResolvedValue(file);
  await fireEvent.press(await screen.findByRole('button', { name: 'Choose a file' }));
  return screen.findByTestId('activity-import-file');
}

describe('what the screen explains', () => {
  it('names the eight columns of the file, with what each one holds', async () => {
    const server = createFakeServer();
    await open(server);
    expect(await screen.findByTestId('activity-import-columns')).toBeTruthy();
    expect(IMPORT_COLUMNS.map((column) => column.name)).toEqual(['id', 'title', 'date', 'start_time', 'end_time', 'is_all_day', 'location', 'description']);
    for (const column of IMPORT_COLUMNS) {
      expect(screen.getByRole('text', { name: `${column.name}: ${column.help}` })).toBeTruthy();
    }
  });
});

describe('the template', () => {
  it('is downloaded and shared from activities/import/template', async () => {
    download.mockResolvedValue({ shared: true, fileName: 'activities-template.csv' });
    const server = createFakeServer();
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Get the template' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/activities/import/template', fileName: 'activities-template.csv', mime: 'text/csv', getToken: expect.any(Function) }),
    );
  });

  it("says so when the phone can't share files, and gives the server's sentence when the download fails", async () => {
    download.mockResolvedValueOnce({ shared: false, fileName: 'activities-template.csv' });
    const server = createFakeServer();
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Get the template' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("This phone can't share files."));

    download.mockRejectedValueOnce(new FileError({ status: 403, code: 'forbidden', message: "You don't have access to this." }));
    await fireEvent.press(screen.getByRole('button', { name: 'Get the template' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("You don't have access to this."));
  });
});

describe('choosing a file', () => {
  it('shows the chosen file with its size, and sends nothing yet', async () => {
    const server = createFakeServer();
    installImportRoutes(server);
    await open(server);
    const card = await chooseFile();
    expect(card).toHaveTextContent(/activities\.csv/);
    expect(card).toHaveTextContent(/1 KB/);
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ maxBytes: 20 * 1024 * 1024 }));
    expect(server.requests(IMPORT)).toHaveLength(0);
  });

  it('refuses a file that is not CSV or Excel, before anything is uploaded', async () => {
    const server = createFakeServer();
    installImportRoutes(server);
    await open(server);
    pick.mockResolvedValue({ uri: 'file:///cache/photo.jpg', name: 'photo.jpg', type: 'image/jpeg', size: 900 });
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose a file' }));
    expect(await screen.findByText(WRONG_TYPE_MESSAGE)).toBeTruthy();
    expect(screen.queryByTestId('activity-import-file')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import this file' })).toBeNull();
    expect(server.requests(IMPORT)).toHaveLength(0);
  });

  it('refuses a file above 20 MB, before anything is uploaded', async () => {
    const server = createFakeServer();
    installImportRoutes(server);
    await open(server);
    pick.mockRejectedValue(new FileError({ status: 0, code: 'file_too_large', message: 'That file is too large (21.0 MB). The limit is 20.0 MB. Choose a smaller one.' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose a file' }));
    expect(await screen.findByText('That file is too large (21.0 MB). The limit is 20.0 MB. Choose a smaller one.')).toBeTruthy();
    expect(server.requests(IMPORT)).toHaveLength(0);
  });

  it('does nothing when the person closes the picker', async () => {
    const server = createFakeServer();
    installImportRoutes(server);
    await open(server);
    pick.mockResolvedValue({ canceled: true });
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose a file' }));
    await waitFor(() => expect(pick).toHaveBeenCalled());
    expect(screen.queryByTestId('activity-import-file')).toBeNull();
    expect(screen.queryByTestId('activity-import-problem')).toBeNull();
  });
});

describe('the upload', () => {
  it('sends the file in the field "file" with an Idempotency-Key and says "Activities imported."', async () => {
    const server = createFakeServer();
    const room = installImportRoutes(server);
    const app = await open(server);
    // The month the Activities screen showed is marked stale, so it reads again when it is next opened.
    app.client.setQueryData(['activity', 'list', { view: 'month', month: '2026-11' }], { data: [], meta: {} });
    await chooseFile();

    await fireEvent.press(screen.getByRole('button', { name: 'Import this file' }));
    expect(await screen.findByText(IMPORTED_MESSAGE)).toBeTruthy();
    expect(server.requests(IMPORT)).toHaveLength(1);
    expect(server.requests(IMPORT)[0].idempotencyKey).toBeTruthy();
    expect(server.requests(IMPORT)[0].bearer).toBe(app.token);
    expect([...room.forms[0].keys()]).toEqual(['file']);
    expect(app.client.getQueryState(['activity', 'list', { view: 'month', month: '2026-11' }])?.isInvalidated).toBe(true);
    // The way on: back to the activities, or another file.
    expect(screen.getByRole('button', { name: 'Back to activities' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import another file' })).toBeTruthy();
  });

  it('lists the rows that failed: the row, the column and the server\'s sentence, and says the others were saved', async () => {
    const server = createFakeServer();
    installImportRoutes(server, {
      imported: false,
      failures: [
        { row: 3, attribute: 'date', errors: ['The date does not match the format Y-m-d.'] },
        { row: 7, attribute: 'title', errors: ['The title field is required.'] },
      ],
    });
    const app = await open(server);
    app.client.setQueryData(['activity', 'list', { view: 'month', month: '2026-11' }], { data: [], meta: {} });
    await chooseFile();
    await fireEvent.press(screen.getByRole('button', { name: 'Import this file' }));

    expect(await screen.findByText('2 rows could not be imported')).toBeTruthy();
    expect(screen.getByText('The other rows were saved. Put only the rows below in a new file, fix them and import it.')).toBeTruthy();
    expect(screen.queryByText(IMPORTED_MESSAGE)).toBeNull();
    expect(screen.getByRole('text', { name: 'Row 3, column date: The date does not match the format Y-m-d.' })).toBeTruthy();
    expect(screen.getByRole('text', { name: 'Row 7, column title: The title field is required.' })).toBeTruthy();
    // Some rows were saved, so the calendar reads again.
    expect(app.client.getQueryState(['activity', 'list', { view: 'month', month: '2026-11' }])?.isInvalidated).toBe(true);
  });

  it('starts again with another file, with a key of its own', async () => {
    const server = createFakeServer();
    installImportRoutes(server);
    await open(server);
    await chooseFile();
    await fireEvent.press(screen.getByRole('button', { name: 'Import this file' }));
    await screen.findByText(IMPORTED_MESSAGE);
    await fireEvent.press(screen.getByRole('button', { name: 'Import another file' }));
    await chooseFile({ uri: 'file:///cache/second.xlsx', name: 'second.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 2048 });
    await fireEvent.press(screen.getByRole('button', { name: 'Import this file' }));
    await waitFor(() => expect(server.requests(IMPORT)).toHaveLength(2));
    const [first, second] = server.requests(IMPORT);
    expect(first.idempotencyKey).not.toBe(second.idempotencyKey);
  });

  it('after a lost answer sends the same file again with the same key, so the rows are imported once', async () => {
    const server = createFakeServer();
    const room = installImportRoutes(server);
    server.dropResponse({ match: IMPORT });
    await open(server);
    await chooseFile();
    await fireEvent.press(screen.getByRole('button', { name: 'Import this file' }));

    expect(await screen.findByTestId('activity-import-error')).toBeTruthy();
    expect(screen.getByText("Couldn't import the file")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(IMPORTED_MESSAGE)).toBeTruthy();

    const sent = server.requests(IMPORT);
    expect(sent).toHaveLength(2);
    expect(sent[0].idempotencyKey).toBe(sent[1].idempotencyKey);
    expect(server.applied(IMPORT)).toHaveLength(1);
    expect(room.forms).toHaveLength(1);
  });

  it("shows the server's sentence for a file it refuses, and offers another file instead of a retry", async () => {
    const server = createFakeServer();
    installImportRoutes(server, validationFailed({ file: ['That file could not be read.'] }, 'That file could not be read.'));
    await open(server);
    await chooseFile();
    await fireEvent.press(screen.getByRole('button', { name: 'Import this file' }));
    expect(await screen.findByText('That file could not be read.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import this file' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Choose another file' })).toBeTruthy();
  });

  it('sends the file once when the button is pressed twice', async () => {
    const server = createFakeServer();
    installImportRoutes(server);
    await open(server);
    await chooseFile();
    const send = screen.getByRole('button', { name: 'Import this file' });
    await fireEvent.press(send);
    await fireEvent.press(send);
    await screen.findByText(IMPORTED_MESSAGE);
    expect(server.requests(IMPORT)).toHaveLength(1);
  });
});

describe('without a connection', () => {
  it('says that importing needs one, and sends nothing', async () => {
    const server = createFakeServer();
    installImportRoutes(server);
    const app = await open(server);
    await chooseFile();
    await app.setOnline(false);

    expect(await screen.findByTestId('activity-import-offline')).toBeTruthy();
    expect(screen.getByText('Importing needs a connection')).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Import this file' });
    expect(send.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(send);
    expect(server.requests(IMPORT)).toHaveLength(0);
    // The template is a download: it needs one too.
    expect(screen.getByRole('button', { name: 'Get the template' }).props.accessibilityState.disabled).toBe(true);
    expect(download).not.toHaveBeenCalled();
  });
});

describe('who may import', () => {
  it('shows the "no access" card to a person without activity.manage, with no template and no picker', async () => {
    const server = createFakeServer();
    await open(server, { caps: READ_CAPS, session: 'employee' });
    expect(await screen.findByTestId('activity-import-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose a file' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Get the template' })).toBeNull();
    expect(screen.queryByTestId('activity-import-columns')).toBeNull();
  });

  it('says what the server said when it refuses a person the app thought could import', async () => {
    const server = createFakeServer();
    installImportRoutes(server, forbidden("You don't have access to this."));
    await open(server);
    await chooseFile();
    await fireEvent.press(screen.getByRole('button', { name: 'Import this file' }));
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
  });
});

describe('uploadFailure', () => {
  it('prefers the sentence the server gave for the file, then the plain one for the error', () => {
    expect(uploadFailure(new ApiError({ status: 422, code: 'validation_failed', message: 'Please check the form.', fields: { file: ['The file must be a CSV.'] } }))).toEqual({
      message: 'The file must be a CSV.',
      retryable: false,
    });
    expect(uploadFailure(new ApiError({ status: 0, code: 'network', message: 'offline' }))).toEqual({ message: 'Check your connection and try again.', retryable: true });
    expect(uploadFailure(new ApiError({ status: 429, code: 'rate_limited', message: 'slow down' })).retryable).toBe(true);
  });
});
