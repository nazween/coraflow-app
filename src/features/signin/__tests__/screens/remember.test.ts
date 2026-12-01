import { kv, stored, wipeUserData } from '@/lib/storage';

import { forgetPersonUnlessRemembered, isRemembering, recordRememberChoice, rememberedStaffId } from '../../remember';

const KEY = 'device.signin.keep';

/** What the auth core keeps after a sign-in (session.ts `remember`): the secret, the last staff ID and the name. */
async function signedInAs(staffId: string, name = 'Test Person') {
  await stored.deviceSecret.set(staffId, `secret-of-${staffId}`);
  await stored.lastStaffId.set(staffId);
  await stored.lastUserName.set(name);
}

/** What a normal sign-out does to the phone (session.ts runEnd -> wipeUserData on a personal phone). */
const signOut = () => wipeUserData({ keepDeviceSecrets: true });

describe('the choice', () => {
  it('is "remember" until a sign-in was done with the box unticked', async () => {
    expect(await isRemembering()).toBe(true);
    await recordRememberChoice(false);
    expect(await isRemembering()).toBe(false);
    expect(await kv.get(KEY)).toBe(false);
    await recordRememberChoice(true);
    expect(await isRemembering()).toBe(true);
    expect(await kv.get(KEY)).toBeNull();
  });

  it('is kept by a sign-out: it is a setting of the phone, not of the person', async () => {
    await recordRememberChoice(false);
    await signOut();
    expect(await kv.get(KEY)).toBe(false);
  });

  it('never throws when the store refuses it: a sign-in must not fail over a preference', async () => {
    const set = jest.spyOn(kv, 'set').mockRejectedValueOnce(new Error('disk full'));
    await expect(recordRememberChoice(false)).resolves.toBeUndefined();
    set.mockRestore();
  });
});

describe('what the next sign-in starts with', () => {
  it('is the last person to sign in, while the phone is keeping them', async () => {
    await signedInAs('TGI9002');
    expect(await rememberedStaffId()).toBe('TGI9002');
  });

  it('is nobody when the phone has been told to forget them, or has seen nobody', async () => {
    expect(await rememberedStaffId()).toBeNull();
    await signedInAs('TGI9002');
    await recordRememberChoice(false);
    expect(await rememberedStaffId()).toBeNull();
  });
});

describe('remember me ticked', () => {
  it('keeps the staff ID, the name and the PIN device secret through a sign-out, and forgets nothing at the front door', async () => {
    await signedInAs('CCM9001');
    await recordRememberChoice(true);

    await signOut();
    expect(await forgetPersonUnlessRemembered()).toBe(false);

    expect(await stored.lastStaffId.get()).toBe('CCM9001');
    expect(await stored.lastUserName.get()).toBe('Test Person');
    expect(await stored.deviceSecret.get('CCM9001')).toBe('secret-of-CCM9001');
    expect(await rememberedStaffId()).toBe('CCM9001');
  });
});

describe('remember me unticked', () => {
  it('leaves nothing about the person on the phone after the sign-out: no staff ID, no name, no PIN secret', async () => {
    await signedInAs('CCM9001');
    await recordRememberChoice(false);

    // While signed in, nothing is touched: the session works as usual.
    expect(await stored.lastStaffId.get()).toBe('CCM9001');

    await signOut();
    // The core keeps them on a normal sign-out; the front door removes them before it asks who to show.
    expect(await stored.deviceSecret.get('CCM9001')).toBe('secret-of-CCM9001');
    expect(await forgetPersonUnlessRemembered()).toBe(true);

    expect(await stored.lastStaffId.get()).toBeNull();
    expect(await stored.lastUserName.get()).toBeNull();
    expect(await stored.deviceSecret.get('CCM9001')).toBeNull();
    expect(await rememberedStaffId()).toBeNull();
  });

  it('forgets once: the marker goes with the person, so the next sign-in starts clean', async () => {
    await signedInAs('CCM9001');
    await recordRememberChoice(false);
    expect(await forgetPersonUnlessRemembered()).toBe(true);
    expect(await kv.get(KEY)).toBeNull();
    expect(await forgetPersonUnlessRemembered()).toBe(false);

    // Someone else signs in with the box ticked afterwards: they are kept.
    await signedInAs('TP9001');
    await recordRememberChoice(true);
    await signOut();
    expect(await forgetPersonUnlessRemembered()).toBe(false);
    expect(await stored.lastStaffId.get()).toBe('TP9001');
  });

  it('forgets only the person who unticked it: another person\'s PIN secret on the same phone stays', async () => {
    await stored.deviceSecret.set('TP9001', 'secret-of-TP9001');
    await signedInAs('CCM9001');
    await recordRememberChoice(false);

    await forgetPersonUnlessRemembered();
    expect(await stored.deviceSecret.get('CCM9001')).toBeNull();
    expect(await stored.deviceSecret.get('TP9001')).toBe('secret-of-TP9001');
  });

  it('forgets a shared-account style ID too', async () => {
    await signedInAs('sysadmin');
    await recordRememberChoice(false);
    await forgetPersonUnlessRemembered();
    expect(await stored.lastStaffId.get()).toBeNull();
    expect(await stored.deviceSecret.get('sysadmin')).toBeNull();
  });

  it('keeps the marker and says so when a deletion failed, so the next visit tries again', async () => {
    await signedInAs('CCM9001');
    await recordRememberChoice(false);
    const clear = jest.spyOn(stored.lastUserName, 'clear').mockRejectedValueOnce(new Error('keychain locked'));

    expect(await forgetPersonUnlessRemembered()).toBe(false);
    expect(await kv.get(KEY)).toBe(false);
    clear.mockRestore();

    expect(await forgetPersonUnlessRemembered()).toBe(true);
    expect(await stored.lastUserName.get()).toBeNull();
    expect(await kv.get(KEY)).toBeNull();
  });

  it('does nothing and does not throw when there is nobody to forget', async () => {
    await recordRememberChoice(false);
    await expect(forgetPersonUnlessRemembered()).resolves.toBe(true);
  });
});
