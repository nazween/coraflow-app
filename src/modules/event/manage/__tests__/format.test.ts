import {
  CHANNEL_OPTIONS,
  OFFLINE_SEND_MESSAGE,
  RECENTLY_SENT_MESSAGE,
  broadcastSentence,
  channelLabel,
  resultLines,
} from '../format';
import { CHANNELS } from '../types';
import { isShareableLink, shareMessage } from '../share';

describe('the ways to tell staff', () => {
  it('are the four channels of the API, in the order the chips show them', () => {
    expect(CHANNEL_OPTIONS.map((option) => option.value)).toEqual([...CHANNELS]);
    expect(CHANNEL_OPTIONS.map((option) => option.label)).toEqual(['In the app', 'WhatsApp', 'Email', 'WhatsApp and email']);
    expect(channelLabel('both')).toBe('WhatsApp and email');
  });

  it('say in one plain sentence what will happen', () => {
    expect(broadcastSentence('app')).toBe('Everyone gets a notification in CoraFlow.');
    expect(broadcastSentence('whatsapp')).toBe('Every active staff member gets a WhatsApp message with a personal link.');
    expect(broadcastSentence('email')).toBe('Every active staff member gets an email with a personal link.');
    expect(broadcastSentence('both')).toBe('Every active staff member gets a WhatsApp message and an email, each with a personal link.');
  });

  it('have the sentences the screen shows when nothing is sent', () => {
    expect(OFFLINE_SEND_MESSAGE).toBe('Connect to send this.');
    expect(RECENTLY_SENT_MESSAGE).toBe('This was sent a moment ago.');
  });
});

describe('what the server did', () => {
  const result = { queued: 7, invites_created: 5, whatsapp_sent: 3, emails_queued: 1 };

  it('is one line for the app channel', () => {
    expect(resultLines('app', { queued: 1, invites_created: 0, whatsapp_sent: 0, emails_queued: 0 })).toEqual(['The notification is on its way to everyone.']);
  });

  it('counts the WhatsApp messages and the links for WhatsApp, the emails and the links for email, and both for both', () => {
    expect(resultLines('whatsapp', result)).toEqual(['3 WhatsApp messages sent.', '5 personal links made.']);
    expect(resultLines('email', result)).toEqual(['1 email queued.', '5 personal links made.']);
    expect(resultLines('both', result)).toEqual(['3 WhatsApp messages sent.', '1 email queued.', '5 personal links made.']);
  });

  it('says "1 personal link" and "1 WhatsApp message" in the singular', () => {
    expect(resultLines('whatsapp', { queued: 1, invites_created: 1, whatsapp_sent: 1, emails_queued: 0 })).toEqual(['1 WhatsApp message sent.', '1 personal link made.']);
  });
});

describe('the link of an event', () => {
  it('is shared only when it is a web address', () => {
    expect(isShareableLink('https://portal.example.test/events/join/abc')).toBe(true);
    expect(isShareableLink('http://portal.example.test/x')).toBe(true);
    for (const bad of ['', '  ', 'javascript:alert(1)', 'ftp://x', 'not a link', null, undefined]) expect(isShareableLink(bad)).toBe(false);
  });

  it('comes with the name of the event', () => {
    expect(shareMessage(' Beach football ')).toBe('Beach football: sign up here');
    expect(shareMessage('')).toBe('Sign up for this event');
  });
});
