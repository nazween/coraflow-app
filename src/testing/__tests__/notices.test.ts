import { fakeNotice, noticeEvent, resetFakeNotices } from '../notices';
import { fakeSocket, pusherModule } from '../socket';

describe('fakeNotice', () => {
  beforeEach(() => resetFakeNotices());

  it('builds {module, entity, id, action, version} and takes the next free version each time', () => {
    expect(fakeNotice('exit_pass', 'pass', 12, 'approved')).toEqual({ module: 'exit_pass', entity: 'pass', id: 12, action: 'approved', version: 1000 });
    expect(fakeNotice('feed', 'post', null, 'created').version).toBe(1001);
    expect(fakeNotice('feed', 'post', 'abc', 'deleted').version).toBe(1002);
  });

  it('keeps a version you choose without using up a number', () => {
    expect(fakeNotice('feed', 'post', 3, 'created', 40).version).toBe(40);
    expect(fakeNotice('feed', 'post', 3, 'updated').version).toBe(1000);
  });

  it('resetFakeNotices starts the counter again', () => {
    fakeNotice('a', 'b', 1, 'c');
    resetFakeNotices();
    expect(fakeNotice('a', 'b', 1, 'c').version).toBe(1000);
  });
});

describe('noticeEvent', () => {
  it('is the data of a socket `change` event: one version and one spread for all its notices, no version on a notice', () => {
    const first = fakeNotice('exit_pass', 'pass', 12, 'approved', 41);
    const second = fakeNotice('feed', 'post', 3, 'created', 43);
    expect(noticeEvent([first, second])).toEqual({
      version: 43,
      spread: 3,
      notices: [
        { module: 'exit_pass', entity: 'pass', id: 12, action: 'approved' },
        { module: 'feed', entity: 'post', id: 3, action: 'created' },
      ],
    });
    expect(noticeEvent([first], { version: 99, spread: 10 })).toMatchObject({ version: 99, spread: 10 });
  });
});

describe('fakeSocket', () => {
  it('says nothing exists until the app has made a client, and throws when asked for the client before that', () => {
    const socket = fakeSocket(9004);
    socket.reset();
    expect(socket.exists).toBe(false);
    expect(socket.live).toBe(false);
    expect(() => socket.pusher).toThrow('no FakePusher');
  });

  it('exports the module that replaces pusher-js: a default export, the fake client', () => {
    expect(pusherModule.__esModule).toBe(true);
    expect(typeof pusherModule.default).toBe('function');
  });
});
