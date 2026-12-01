/**
 * The words of events, part 2: how staff can be told (the channels), what will happen when they are, and what the server said it
 * did. Pure functions, so the form, the broadcast screen and the tests all say the same thing.
 */
import type { BroadcastResult, NotifyChannel } from './types';

export interface ChannelOption {
  value: NotifyChannel;
  label: string;
}

/** The four ways to tell staff, in the order the chips show them. */
export const CHANNEL_OPTIONS: readonly ChannelOption[] = [
  { value: 'app', label: 'In the app' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'both', label: 'WhatsApp and email' },
];

/** The chip's words for a channel. */
export function channelLabel(channel: NotifyChannel): string {
  return CHANNEL_OPTIONS.find((option) => option.value === channel)?.label ?? 'In the app';
}

/** One plain sentence of what will happen when staff are told by this channel. */
export function broadcastSentence(channel: NotifyChannel): string {
  switch (channel) {
    case 'whatsapp':
      return 'Every active staff member gets a WhatsApp message with a personal link.';
    case 'email':
      return 'Every active staff member gets an email with a personal link.';
    case 'both':
      return 'Every active staff member gets a WhatsApp message and an email, each with a personal link.';
    default:
      return 'Everyone gets a notification in CoraFlow.';
  }
}

/** What Delete says it will do, in the question that names the event. */
export const DELETE_MESSAGE = "This removes the event and everyone's place on it. It can't be undone.";

/** Said when the person tries to send with no connection. A broadcast is never kept for later. */
export const OFFLINE_SEND_MESSAGE = 'Connect to send this.';
/** Said when the server refused a second broadcast of the same event inside a minute. */
export const RECENTLY_SENT_MESSAGE = 'This was sent a moment ago.';
/**
 * A new event with "Tell staff" on and no connection: it is refused, so the announcement cannot fire by surprise whenever the
 * phone next connects. Without "Tell staff" the event is saved on the phone and sent later.
 */
export const NOTIFY_OFFLINE_MESSAGE = 'Connect to tell staff, or turn Tell staff off to save the event for later.';

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** What the server did, as sentences for the result card. A channel that was not used says nothing. */
export function resultLines(channel: NotifyChannel, result: BroadcastResult): string[] {
  if (channel === 'app') return ['The notification is on its way to everyone.'];
  const lines: string[] = [];
  if (channel === 'whatsapp' || channel === 'both') lines.push(`${plural(result.whatsapp_sent, 'WhatsApp message', 'WhatsApp messages')} sent.`);
  if (channel === 'email' || channel === 'both') lines.push(`${plural(result.emails_queued, 'email', 'emails')} queued.`);
  lines.push(`${plural(result.invites_created, 'personal link', 'personal links')} made.`);
  return lines;
}
