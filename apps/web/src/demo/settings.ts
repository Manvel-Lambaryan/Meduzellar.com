/** Sample choices behind Personal settings. Kept in this browser; nothing is sent. */
import { createStore } from './store';

export type NotificationKey =
  'mentions' | 'messages' | 'applications' | 'orders' | 'products' | 'digest';

export type SampleDevice = {
  id: string;
  title: string;
  detail: string;
  kind: 'computer' | 'windows' | 'phone';
};

/** The devices of the sample account, as seen from a computer and from a phone. */
export const sampleDevices: Record<'desk' | 'phone', SampleDevice[]> = {
  desk: [
    {
      id: 'here',
      title: 'This computer',
      detail: 'Chrome on macOS, Yerevan. Active now.',
      kind: 'computer',
    },
    {
      id: 'windows',
      title: 'Windows device',
      detail: 'Edge on Windows. Signed in yesterday.',
      kind: 'windows',
    },
    {
      id: 'mobile',
      title: 'Phone',
      detail: 'Safari on iPhone, Yerevan. Active 2 days ago.',
      kind: 'phone',
    },
  ],
  phone: [
    {
      id: 'here',
      title: 'This phone',
      detail: 'Safari on iPhone, Yerevan. Active now.',
      kind: 'phone',
    },
    {
      id: 'mobile',
      title: 'Computer',
      detail: 'Chrome on macOS, Yerevan. Active today.',
      kind: 'computer',
    },
    {
      id: 'windows',
      title: 'Windows device',
      detail: 'Edge on Windows. Signed in yesterday.',
      kind: 'computer',
    },
  ],
};

export const settingsStore = createStore('settings', {
  username: 'mira.tester',
  email: 'mira@example.test',
  online: true,
  activitySummary: false,
  signInAlerts: true,
  twoStep: false,
  resetSent: false,
  signedOut: [] as string[],
  notifications: {
    mentions: true,
    messages: true,
    applications: true,
    orders: true,
    products: false,
    digest: false,
  } as Record<NotificationKey, boolean>,
  exportRequested: false,
  deactivated: false,
  notifyPriced: false,
});
