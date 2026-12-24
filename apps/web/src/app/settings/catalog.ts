import type { IconName } from '../chat/icons';

export type Field = {
  icon?: IconName;
  label: string;
  kind:
    | 'switch'
    | 'select'
    | 'radio'
    | 'voice'
    | 'wave'
    | 'exchange'
    | 'meter'
    | 'camera'
    | 'format'
    | 'palette'
    | 'wallpaper'
    | 'reset'
    | 'device'
    | 'connection'
    | 'steps'
    | 'date'
    | 'search'
    | 'segments'
    | 'themes'
    | 'multi'
    | 'language'
    | 'slider'
    | 'time'
    | 'text'
    | 'action'
    | 'confirm'
    | 'drawer'
    | 'support'
    | 'appearance'
    | 'status'
    | 'table'
    | 'matrix'
    | 'usage'
    | 'preview'
    | 'link'
    | 'help'
    | 'consent';
  detail: string;
  options: string[];
};
/** A card whose content comes from an existing API (see ./live.tsx), not the preview. */
export type LiveKind =
  | 'account'
  | 'activity'
  | 'sessions'
  | 'security'
  | 'contact'
  | 'blocked'
  | 'region'
  | 'storage'
  | 'support'
  | 'invitations'
  | 'workspace'
  | 'members'
  | 'invites'
  | 'policies'
  | 'audit';
export type Card = { title: string; icon: IconName; fields: Field[]; live?: LiveKind };
export type Section = {
  id: string;
  title: string;
  icon: IconName;
  description: string;
  cards: Card[];
};

const field = (label: string, kind: Field['kind'], detail = '', ...options: string[]): Field => ({
  label,
  kind,
  detail,
  options,
});
const card = (title: string, icon: IconName, ...fields: Field[]): Card => ({ title, icon, fields });
const live = (title: string, icon: IconName, kind: LiveKind, ...fields: Field[]): Card => ({
  title,
  icon,
  fields,
  live: kind,
});
const page = (
  id: string,
  title: string,
  icon: IconName,
  description: string,
  ...cards: Card[]
): Section => ({ id, title, icon, description, cards });
const toggle = (label: string, detail = '') => field(label, 'switch', detail);
const choose = (label: string, ...values: string[]) => field(label, 'select', '', ...values);
const action = (label: string, detail: string) => field(label, 'action', detail);
const confirm = (label: string, detail: string) => field(label, 'confirm', detail);
const table = (label: string, ...columns: string[]) => field(label, 'table', '', ...columns);
const usage = (label: string, detail: string) => field(label, 'usage', detail);
const scope = ['Members only', 'Team leads', 'Administrators'];
const visibility = ['Only me', 'Contacts', 'Everyone'];
const languages = [
  'English',
  'Armenian',
  'Arabic',
  'Chinese',
  'Dutch',
  'French',
  'German',
  'Greek',
  'Hindi',
  'Italian',
  'Japanese',
  'Korean',
  'Portuguese',
  'Russian',
  'Spanish',
  'Turkish',
  'Ukrainian',
];
const language = (label: string) => field(label, 'language', '', ...languages);
const preview = field('Live Preview', 'preview');
const policy = (label: string) => choose(label, 'Ask for approval', 'Allow', 'Restrict');

const status = (...names: string[]) => names.map((name) => field(name, 'status'));
const options = (label: string, ...choices: string[]) => field(label, 'segments', '', ...choices);
const notify = (icon: IconName, label: string, detail: string): Field => ({
  ...toggle(label, detail),
  icon,
});
const retention = (label: string) =>
  choose(label, 'No automatic deletion', 'After 7 days', 'After 30 days', 'After 1 year');
const support = (business = false) => [
  card(
    business ? 'Business Help Center' : 'Help Center',
    'search',
    field('Search help articles', 'help', business ? 'Office' : 'Personal'),
    ...(business
      ? [
          action(
            'Business documentation',
            'Workspace guides are listed above. External documentation is unavailable.',
          ),
        ]
      : []),
  ),
  ...(
    [
      [
        'headset',
        business ? 'Contact business support' : 'Contact support',
        'Describe the guidance you need.',
      ],
      [
        'flag',
        business ? 'Report workspace problem' : 'Report a problem',
        'Explain what happened and how to reproduce it.',
      ],
      ['send', 'Send feedback', 'Suggest an improvement to Meduzellar.'],
    ] as const
  ).map(([icon, label, detail]) => card(label, icon, field(label, 'support', detail))),
  card(
    'Legal information',
    'fileText',
    field('Terms of Service', 'link', '/terms'),
    field('Privacy Policy', 'link', '/privacy'),
    ...(business
      ? []
      : [action('Community Guidelines', 'The guidelines are not published here yet.')]),
  ),
  card('Application information', 'info', ...status('Application version', 'Release information')),
];
export const personal = [
  page(
    'account',
    'Account Management',
    'user',
    'Review your account details, contact information and sign-in connections.',
    live('Account overview', 'user', 'account'),
    live('Workspace invitations', 'briefcase', 'invitations'),
    card(
      'Contact information',
      'phone',
      action('Change email', 'Verify your identity and confirm the new email address with a code.'),
      action('Change phone number', 'Verify your identity before confirming a new number.'),
    ),
    card(
      'Danger Zone',
      'trash',
      confirm('Deactivate account', 'Pause access to your account until you reactivate it.'),
      confirm(
        'Delete account',
        'Permanently delete your account and personal data, subject to retention requirements.',
      ),
    ),
  ),
  page(
    'privacy',
    'Privacy & Security',
    'shield',
    'Control your visibility and explore stronger ways to sign in.',
    live('Password & sign-in alerts', 'shield', 'security'),
    card(
      'Stronger sign-in',
      'shield',
      action(
        'Set up two-factor authentication',
        'Pair an authenticator app, confirm its code and store recovery codes securely.',
      ),
      action(
        'Set up a passkey',
        'Verify your identity, then create a passkey with your device or password manager.',
      ),
    ),
    live('Who can reach me', 'search', 'contact'),
    card(
      'Groups & requests',
      'search',
      choose('Who can invite me to groups', 'Contacts', 'Everyone', 'Nobody'),
      choose('Message requests', 'Ask first', 'Allow', 'Block'),
    ),
    card(
      'Personal information visibility',
      'eye',
      ...['Phone number', 'Email address', 'Profile picture', 'Professional profile'].map((x) =>
        choose(x, ...visibility),
      ),
    ),
    live('Messenger privacy', 'history', 'activity'),
    live('Blocked people', 'shield', 'blocked'),
    card(
      'Security management',
      'shield',
      field(
        'Security activity history',
        'drawer',
        'Sign-in and recovery events require a connected activity log.',
      ),
    ),
  ),
  page(
    'chat',
    'Chat Settings',
    'chat',
    'Customize message layout and composing behavior.',
    card(
      'Message appearance',
      'palette',
      field('Bubble shape', 'segments', '', 'Rounded', 'Square'),
      options('Message text size', 'Medium', 'Small', 'Large'),
      toggle('Show timestamps'),
      options('Default emoji reaction', '👍', '❤️', '👏', '✨'),
      choose('Double-click action', 'React', 'Reply', 'None'),
      preview,
    ),
    card(
      'Composer',
      'send',
      choose('Send messages with', 'Enter', 'Shift + Enter', 'Ctrl / ⌘ + Enter'),
      toggle('Show formatting toolbar'),
    ),
    card(
      'Conversation management',
      'archive',
      ...['Chat folders', 'Archived chats', 'Saved messages', 'Message requests'].map((n) =>
        field(n, 'drawer', 'This collection is unavailable without a Messenger connection.'),
      ),
    ),
    card(
      'Voice messages',
      'mic',
      field('Playback speed', 'radio', '', '0.5x', '1x', '1.5x', '2x'),
      toggle('Continuous playback'),
    ),
    card('Message retention', 'history', retention('Auto-delete messages')),
  ),
  page(
    'calls',
    'Calls & Meetings',
    'video',
    'Preview device preferences without accessing your camera or microphone.',
    card(
      'Audio devices',
      'mic',
      choose('Microphone', 'System default', 'Ask before joining'),
      choose('Speaker', 'System default', 'Ask before joining'),
      field('Audio level', 'meter'),
      action(
        'Test microphone',
        'Check the selected input and monitor its level. No audio is captured.',
      ),
      action('Test speaker', 'A sound check requires an active audio output.'),
    ),
    card(
      'Video devices',
      'video',
      choose('Camera', 'System default', 'Ask before joining'),
      toggle('Mirror self-view'),
      field('Camera preview', 'camera'),
      action('Test camera', 'Frame and lighting checks require a connected camera.'),
    ),
    card(
      'Audio processing',
      'sliders',
      toggle('Noise cancellation'),
      toggle('Echo cancellation'),
      toggle('Automatic microphone gain'),
    ),
    card(
      'Call quality',
      'broadcast',
      choose('Quality', 'Automatic', 'High quality', 'Standard quality', 'Low data mode'),
    ),
    card(
      'Meeting preferences',
      'calendar',
      toggle('Join muted'),
      toggle('Start with camera off'),
      choose('Default duration', '30 minutes', '45 minutes', '1 hour'),
      choose('Screen sharing', 'Ask each time', 'Window', 'Entire screen'),
    ),
  ),
  page(
    'ai',
    'AI & Translation',
    'sparkle',
    'Choose how translated speech and captions would appear.',
    card(
      'Voice mode',
      'broadcast',
      field(
        'Translated speech',
        'voice',
        '',
        'Personal AI Voice',
        'Standard AI Voice',
        'Subtitles Only',
      ),
      field('How it works', 'exchange'),
    ),
    card(
      'My AI Voice',
      'mic',
      field('Voice profile', 'wave', 'Voice profile availability is unknown.'),
      field(
        'I consent to processing my voice to create a personal AI voice',
        'consent',
        'This selection stays on this device until reload.',
      ),
      action('Create voice profile', 'Review consent and plan a voice sample.'),
      action('Record voice sample', 'Recording is unavailable. The waveform is an illustration.'),
      action('Preview voice', 'No voice sample or synthesized audio is available.'),
      action('Replace voice profile', 'A new verified sample would replace the previous one.'),
      confirm('Delete voice profile', 'Remove the personal voice model and its samples.'),
      confirm('Revoke consent', 'Withdraw permission for future voice processing.'),
    ),
    card(
      'Translation languages',
      'translate',
      field(
        'Speaking language',
        'language',
        'The language you speak.',
        'Detect automatically',
        ...languages,
      ),
      field('Listening language', 'language', 'The language you want to hear.', ...languages),
      toggle('Real-time call translation'),
      toggle('Automatic message translation'),
      toggle('Live subtitles'),
    ),
    card(
      'AI Assistant',
      'sparkle',
      toggle('Assistant suggestions'),
      language('Response language'),
      choose('Response behavior', 'Balanced', 'Concise', 'Detailed'),
      toggle('Use conversation context'),
    ),
    card(
      'History & privacy',
      'shield',
      choose('Translation history', 'Do not keep', 'Keep until cleared'),
      action(
        'AI data processing',
        'Translation may require speech or text processing. No data is sent from this screen.',
      ),
      action(
        'Manage AI consent',
        'Review the purposes for which AI may process content. Voice consent is managed in My AI Voice.',
      ),
    ),
    card(
      'AI usage',
      'layers',
      usage('Translation activity', 'Usage overview'),
      field('View quotas and remaining minutes', 'link', '#personal/payments'),
    ),
  ),
  page(
    'notifications',
    'Notifications',
    'bell',
    'Choose which updates reach you and when.',
    card(
      'Notification categories',
      'layers',
      notify('chat', 'Private messages', 'Direct conversations'),
      notify('team', 'Group messages', 'Activity in group chats'),
      notify('broadcast', 'Channels', 'New channel posts'),
      notify('phone', 'Incoming calls', 'Alerts while someone is calling'),
      notify('history', 'Missed calls', 'Follow up on unanswered calls'),
      notify('briefcase', 'Job opportunities', 'New role matches'),
      notify('store', 'Marketplace orders', 'Purchases and order changes'),
      notify('sparkle', 'Product updates', 'New features and releases'),
    ),
    card(
      'Delivery channels',
      'send',
      toggle('In-app alerts'),
      toggle('Email notifications'),
      toggle('Push notifications'),
    ),
    card(
      'Sounds and previews',
      'music',
      choose('Alert sound', 'Silent', 'Chime', 'Pulse'),
      choose('Incoming call ringtone', 'Default', 'Pulse', 'Silent'),
      field('Notification volume', 'slider', '', '50'),
      action('Preview sound', 'Sound playback is unavailable.'),
      toggle('Show message previews'),
    ),
    card(
      'Do Not Disturb',
      'bellOff',
      toggle('Pause all alerts'),
      field(
        'Notification exceptions',
        'multi',
        '',
        'Priority contacts',
        'Repeated calls',
        'Mentions',
      ),
    ),
    card(
      'Quiet hours',
      'history',
      toggle('Use schedule'),
      field('Start time', 'time', '', '22:00'),
      field('End time', 'time', '', '08:00'),
    ),
  ),
  page(
    'appearance',
    'Appearance',
    'palette',
    'Experiment with styles in a local preview. Use the navbar to change the app theme.',
    card(
      'Theme',
      'palette',
      field('Preview theme', 'themes', '', 'Light', 'Dark', 'Midnight'),
      field('Accent color', 'palette', '', 'Sapphire', 'Teal', 'Violet', 'Indigo', 'Rose', 'Amber'),
      field('Live Preview', 'appearance', 'Sample conversation'),
    ),
    card(
      'Layout',
      'layers',
      field('Text scaling', 'slider', '', '100'),
      choose('Interface density', 'Comfortable', 'Compact'),
      choose('Sidebar style', 'Expanded', 'Icons only'),
    ),
    card(
      'Chat background',
      'image',
      field('Wallpaper', 'wallpaper', '', 'Plain', 'Gradient', 'Dots', 'Grid'),
      action('Custom wallpaper', 'Choose a sample design. Local files are never opened.'),
      field('Reset background', 'reset'),
    ),
    card(
      'Accessibility',
      'play',
      toggle('Reduced motion', 'Overrides animation previews.'),
      toggle('Animate preview'),
      toggle('High contrast'),
    ),
  ),
  page(
    'language',
    'Language & Region',
    'community',
    'Preview language and regional display preferences.',
    card(
      'Language',
      'translate',
      field(
        'Preferred content languages',
        'multi',
        '',
        ...languages.slice(0, 10),
        'Russian',
        'Spanish',
      ),
    ),
    live('Region & formatting', 'calendar', 'region'),
    card(
      'Currency & numbers',
      'community',
      choose(
        'Currency',
        'AMD · Armenian dram',
        'USD · US dollar',
        'EUR · Euro',
        'GBP · British pound',
        'CAD · Canadian dollar',
        'INR · Indian rupee',
        'JPY · Japanese yen',
      ),
      choose('Number format', '1,234.56', '1 234,56', '1.234,56'),
    ),
  ),
  page(
    'storage',
    'Data & Storage',
    'layers',
    'Review storage locations and media transfer preferences.',
    live('Messenger storage', 'layers', 'storage'),
    card(
      'Local cache',
      'archive',
      usage('Cached files', 'Temporary copies on this device.'),
      confirm(
        'Clear cache',
        'Remove temporary copies only. Your cloud files and account would remain intact.',
      ),
    ),

    card(
      'Media downloads',
      'download',
      ...['Images', 'Videos', 'Audio', 'Documents'].map((x) =>
        choose(x, 'Never', 'Wi-Fi only', 'Any network'),
      ),
    ),
    card(
      'Upload preferences',
      'image',
      choose('Image quality', 'Balanced', 'Original', 'Compressed'),
      choose('Video quality', 'Balanced', 'Original', 'Compressed'),
      choose('Compression', 'Automatic', 'Prefer smaller files', 'Off'),
    ),
    card(
      'Personal data',
      'shield',
      action('Export conversations', 'Select a format for a private copy of your conversations.'),
      action('Data retention preferences', 'Review how long personal files should be retained.'),
      confirm(
        'Delete selected personal data',
        'Review the selected data categories. This would not close your account.',
      ),
      action(
        'Export personal data',
        'Request a private copy of your data after identity verification.',
      ),
    ),
  ),
  page(
    'devices',
    'Devices & Sessions',
    'chip',
    'Review device activity and sign-in sessions.',
    card('Current device', 'chip', field('This browser', 'device')),
    live('Active sessions', 'chip', 'sessions'),
    card(
      'Trusted devices',
      'shield',
      table('Trusted devices list', 'Device', 'Added', 'Status'),
      action('Manage trusted devices', 'Select a trusted device to inspect its access.'),
      confirm(
        'Revoke device trust',
        'The selected device would require verification again. No device is selected.',
      ),
    ),
  ),
  page(
    'marketplace',
    'Marketplace',
    'store',
    'Set buying preferences and explore seller tools.',
    card(
      'Buying preferences',
      'store',
      field(
        'Preferred product categories',
        'multi',
        'Launch categories only. Complete Projects and Plugins & Extensions are in controlled pilot. AI Solutions, Design Assets, APIs & Integrations, Mobile Solutions and Business Solutions are planned.',
        'Frontend & UI',
        'Backend Modules',
        'Developer Tools',
      ),
      field(
        'Content preferences',
        'multi',
        '',
        'Recommendations',
        'New arrivals',
        'Followed shops',
      ),
      field('Saved products', 'drawer', 'Saved items and collections require a connected catalog.'),
    ),
    card(
      'Selling preferences',
      'briefcase',
      field('My shops', 'drawer', 'Shop listings and storefront controls are unavailable.'),
      action('Seller account', 'Review seller details and onboarding requirements.'),
      action('Seller preferences', 'Set listing defaults for your shops.'),
      choose('Shop visibility', 'Private', 'Public'),
    ),
    card(
      'Seller finances',
      'fileText',
      action('Seller billing information', 'Manage business billing details for sales.'),
      action('Payout settings', 'Review payout destinations and verification requirements.'),
    ),
  ),
  page(
    'payments',
    'Payments & Subscription',
    'fileTable',
    'Review subscription, billing and usage across Meduzellar.',
    card(
      'Subscription',
      'layers',
      ...status('Current plan', 'Plan status', 'Renewal information'),
      action('Upgrade plan', 'Plan comparisons require a connected subscription catalog.'),
      action('Manage subscription', 'Compare plans and review renewal options.'),
      confirm(
        'Cancel subscription',
        'Review the end date and loss of plan benefits before cancelling.',
      ),
    ),
    card(
      'Payment Methods',
      'fileTable',
      table('Payment methods', 'Method', 'Expiry', 'Default'),
      field('Default payment method', 'status', 'Payment details are unavailable.'),
      action(
        'Add payment method',
        'A secure payment provider is required to add a payment method.',
      ),
    ),
    card(
      'Billing & Invoices',
      'fileText',
      field('Billing history', 'drawer', 'Past payments and receipts are unavailable.'),
      field('Invoices', 'drawer', 'Invoice downloads require a billing connection.'),
      action('Billing information', 'Review your billing address and invoice details.'),
    ),
    card(
      'AI Usage',
      'sparkle',
      usage('AI usage limits', 'Assistant requests'),
      usage('Translation minutes', 'Voice and message translation.'),
    ),
    card(
      'Storage & Publication Limits',
      'layers',
      usage('Storage allowance', 'Cloud capacity included with your plan.'),
      usage('Publication limit', 'Marketplace listings and publications.'),
    ),
    card(
      'Marketplace Fees',
      'store',
      usage('Sales commissions', 'Applicable fees for product sales.'),
    ),
  ),
  page(
    'help',
    'Help & Support',
    'headset',
    'Find guidance, review policies or prepare a support request.',
    live('Support requests', 'headset', 'support'),
    ...support(),
  ),
];
export const office = [
  page(
    'workspace',
    'Workspace Management',
    'briefcase',
    'Preview the public identity and discoverability of the Office.',
    live('Workspace', 'briefcase', 'workspace'),
    card(
      'Discovery',
      'eye',
      choose('Organization type', 'Company', 'Nonprofit', 'Education', 'Other'),
      choose('Directory visibility', 'Private', 'Listed'),
      toggle('Allow membership requests'),
    ),
    card(
      'Danger Zone',
      'trash',
      confirm('Transfer ownership', 'Transfer control to an eligible workspace member.'),
      confirm('Deactivate workspace', 'Pause access for the entire organization.'),
      confirm(
        'Delete workspace',
        'Permanently remove this workspace and its data, subject to retention requirements.',
      ),
    ),
  ),
  page(
    'members',
    'Members & Invitations',
    'team',
    'Organize membership and invitation workflows.',
    live('Members', 'team', 'members'),
    live('Invitations', 'send', 'invites'),
    live('Invitation & directory policy', 'userPlus', 'policies'),
    card('Guests', 'userPlus', toggle('Require approval for guests')),
  ),
  page(
    'teams',
    'Teams & Departments',
    'layers',
    'Structure departments and team membership.',
    card(
      'Organization chart',
      'team',
      table('Departments', 'Department', 'Lead', 'Teams'),
      action('Edit department', 'Review the department name and manager.'),
      action('Assign manager', 'Select a manager for a team or department.'),
      confirm('Delete department', 'Reassign its teams before removal.'),
      action('Create department', 'Choose a department name and assign a lead.'),
    ),
    card(
      'Team structure',
      'layers',
      table('Teams', 'Team', 'Manager', 'Members'),
      action('Create team', 'Name the team and choose a department.'),
      action('Edit team', 'Review the team name and manager.'),
      action('Assign members', 'Choose members for the selected team.'),
      confirm('Delete team', 'Remove this grouping without deleting members.'),
      choose('Membership', 'By invitation', 'Request to join', 'Open to members'),
      toggle('Allow cross-team membership'),
    ),
  ),
  page(
    'roles',
    'Roles & Permissions',
    'shield',
    'Explore role assignments without granting access.',
    card('Permission matrix', 'shield', field('Role capabilities', 'matrix')),
    card(
      'Role management',
      'team',
      choose('Default role', 'Guest', 'Member'),
      action('Create custom role', 'Name a role and review its permissions before assigning it.'),
    ),
  ),
  page(
    'access',
    'Security & Compliance',
    'shield',
    'Define workspace sign-in requirements.',
    card(
      'Access policy',
      'shield',
      toggle('Require two-factor authentication'),
      toggle('Require managed devices'),
      toggle('Require verified member email'),
      choose('Access restrictions', 'Members only', 'Approved networks'),
      field('Configure security alerts', 'link', '#office/alerts'),
      action(
        'Compliance information',
        'Review applicable data handling, retention and audit requirements.',
      ),
      choose('Idle timeout', '15 minutes', '30 minutes', '1 hour'),
    ),
    card(
      'Single sign-on',
      'signOut',
      action(
        'Configure identity provider',
        'Review domain ownership and provider metadata before enabling single sign-on.',
      ),
      toggle('Require single sign-on'),
    ),
  ),
  page(
    'verification',
    'Company Verification',
    'shield',
    'Review organization verification requirements.',
    card(
      'Verification status',
      'shield',
      field('Business identity', 'status', 'Verification records are unavailable.'),
      field(
        'Review requirements',
        'drawer',
        'Prepare registration documentation, proof of address and representative authority. Uploads are unavailable.',
      ),
    ),
    card(
      'Review process',
      'fileText',
      field('Verification steps', 'steps'),
      field(
        'Document checklist',
        'multi',
        'Preparation only. Documents are not collected.',
        'Registration record',
        'Proof of address',
        'Representative authority',
      ),
      table('Verification history', 'Date', 'Stage', 'Result'),
      action('Resubmit verification', 'Review the previous decision and document requirements.'),
      choose('Review coordinator', 'Owner', 'Administrator'),
      action('Request verification', 'Review business records before submitting for verification.'),
    ),
  ),
  page(
    'hiring',
    'Recruitment Settings',
    'briefcase',
    'Organize hiring approvals and recruiting access.',
    card(
      'Job postings',
      'fileText',
      choose('Who can publish jobs', ...scope),
      field(
        'Default employment types',
        'multi',
        '',
        'Full-time',
        'Part-time',
        'Contract',
        'Internship',
      ),
      choose('Candidate review', 'Assigned reviewer', 'Hiring panel'),
      choose('Who can draft openings', ...scope),
      toggle('Require approval before publication'),
    ),
    card(
      'Recruiting teams',
      'team',
      choose('Applicant access', 'Assigned recruiters', 'Hiring team'),
      policy('External reviewers'),
    ),
  ),
  page(
    'messaging',
    'Communication Settings',
    'chat',
    'Set boundaries for workspace communication.',
    card(
      'Conversations',
      'chat',
      policy('External messaging'),
      policy('Guest participation'),
      toggle('Restrict file sharing'),
    ),
    card(
      'Shared spaces',
      'team',
      choose('Who can create groups', ...scope),
      policy('External conversation invitations'),
      retention('Communication retention'),
      choose('Who can create channels', ...scope),
      choose('Who can publish announcements', ...scope),
    ),
  ),
  page(
    'meetings',
    'Calls & Meetings',
    'video',
    'Set meeting rules for organizers and attendees.',
    card(
      'Meeting access',
      'calendar',
      choose('Who can host', ...scope),
      toggle('Require waiting room'),
      policy('External guests'),
    ),
    card(
      'Participation',
      'video',
      policy('Screen sharing'),
      policy('Meeting recording'),
      choose('Default meeting length', '30 minutes', '45 minutes', '1 hour'),
      toggle('Mute participants on entry'),
    ),
  ),
  page(
    'translation',
    'AI & Translation',
    'sparkle',
    'Choose which workspace assistance features may be used.',
    card(
      'Feature access',
      'sparkle',
      policy('AI assistance'),
      policy('Meeting captions'),
      policy('Message translation'),
    ),
    card(
      'Translation defaults',
      'translate',
      language('Default translation language'),
      choose('AI access by role', ...scope),
      action('Set AI spending limit', 'Explore a monthly budget without enabling billing.'),
      choose('Usage policy', 'Ask first', 'Approved work only'),
      choose('Data processing', 'Minimize inputs', 'Allow approved context'),
      field('Workspace billing', 'link', '#office/billing'),
      toggle('Require review of translated publications'),
    ),
  ),
  page(
    'alerts',
    'Notifications',
    'bell',
    'Route administrative alerts to responsible roles.',
    card(
      'Administrative alerts',
      'bell',
      field(
        'Events',
        'multi',
        '',
        'Access changes',
        'New members',
        'Billing updates',
        'Storage notices',
        'Recruitment activity',
        'Marketplace activity',
      ),
      choose('Recipients', 'Owners', 'Owners and administrators'),
    ),
    card(
      'Delivery',
      'send',
      choose('Digest frequency', 'Daily', 'Weekly', 'Monthly'),
      toggle('Immediate security alerts'),
    ),
  ),
  page(
    'commerce',
    'Marketplace',
    'store',
    'Review workspace purchasing and publishing rules.',
    card(
      'Procurement',
      'store',
      table('Organization shops', 'Shop', 'Administrator', 'Visibility'),
      choose('Shop administration', ...scope),
      action('Seller preferences', 'Review the organization’s listing defaults.'),
      action('Configure payouts', 'Requires verified organization financial details.'),
      policy('Product purchases'),
      choose('Purchase reviewer', 'Team lead', 'Finance administrator'),
    ),
    card(
      'Publishing',
      'briefcase',
      choose('Who can submit listings', ...scope),
      toggle('Require internal review'),
      action(
        'Review seller eligibility',
        'Review organization verification and marketplace launch restrictions.',
      ),
    ),
  ),
  page(
    'billing',
    'Billing & Subscription',
    'fileTable',
    'Review Office subscriptions and financial administration.',
    card(
      'Workspace subscription',
      'layers',
      usage('Seat allocation', 'Assigned and available licenses.'),
      ...status('Workspace plan', 'Billing administrators'),
      usage('AI allowance', 'Shared AI usage'),
      usage('Storage allowance', 'Plan capacity'),
      action('Manage subscription', 'Review workspace terms, renewal and seat options.'),
    ),
    card(
      'Finance',
      'fileTable',
      action('Billing information', 'Review business address and invoice details.'),
      table('Payment history', 'Date', 'Amount', 'Status'),
      table('Office invoices', 'Period', 'Amount', 'Status'),
      action('Manage payment methods', 'Review payment sources for the workspace.'),
      choose('Invoice recipient', 'Owner', 'Billing administrator'),
    ),
  ),
  page(
    'capacity',
    'Data & Storage',
    'layers',
    'Plan storage allocation for teams.',
    card(
      'Workspace capacity',
      'layers',
      usage('Shared storage', 'Aggregate workspace file usage.'),
      table('Team allocation', 'Team', 'Quota', 'Usage'),
    ),
    card(
      'Allocation policy',
      'sliders',
      choose('Quota model', 'Shared pool', 'By department'),
      toggle('Warn team leads near capacity'),
    ),
    card(
      'File governance',
      'fileText',
      policy('File uploads'),
      policy('External downloads'),
      retention('Workspace file retention'),
      action('Export workspace data', 'Select workspace-owned data for a restricted export.'),
      confirm(
        'Delete workspace data',
        'Only authorized workspace records could be removed. Legal holds take precedence.',
      ),
      policy('Public links'),
      toggle('Require classification labels'),
    ),
    card(
      'Retention review',
      'history',
      choose('Review cycle', 'Monthly', 'Quarterly', 'Annually'),
      action(
        'Review retention policy',
        'Review workspace file retention and legal hold requirements with an authorized reviewer.',
      ),
    ),
  ),
  page(
    'audit',
    'Audit Logs',
    'history',
    'Review administrative events in the workspace.',
    live('Audit trail', 'history', 'audit'),
    card(
      'Search & export',
      'history',
      field('Search events', 'search'),
      field('Start date', 'date'),
      field('End date', 'date'),
      action('Export audit log', 'Prepare a filtered event report.'),
    ),
  ),
  page(
    'integrations',
    'Integrations',
    'chip',
    'Manage approval rules for connected services.',
    card(
      'Connected services',
      'chip',
      table('Applications', 'Service', 'Access', 'Owner', 'Connection status'),
      field('Available integrations', 'drawer', 'The integration catalog is not connected.'),
      action('Connect application', 'Review publisher and permission details before connecting.'),
      confirm('Disconnect application', 'Stop future synchronization.'),
      confirm('Revoke access', 'Remove all previously granted permissions.'),
      field(
        'Review integration',
        'drawer',
        'Review requested data scopes, publisher and revocation options before connecting a service.',
      ),
    ),
    card(
      'Installation policy',
      'shield',
      policy('Third-party apps'),
      toggle('Require periodic access reviews'),
    ),
  ),
  page(
    'business-help',
    'Help & Support',
    'headset',
    'Find workspace guides, policies and business support.',
    ...support(true),
  ),
];
