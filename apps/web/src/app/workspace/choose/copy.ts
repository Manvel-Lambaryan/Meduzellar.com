export const copy = {
  brand: 'Meduzellar',
  home: 'Meduzellar home',
  welcome: 'Welcome to',
  subtitle: 'Choose your identity and workspace to continue',
  theme: 'Color theme',
  light: 'Light mode',
  dark: 'Dark mode',
  unavailable: 'Workspace onboarding is currently unavailable.',
};

export const workspaceChoices = {
  personal: {
    name: 'User',
    lead: 'Continue as a',
    description: 'Explore projects, connect with professionals, and grow your skills.',
    action: 'Continue as User',
    unavailable: 'Personal workspace onboarding is currently unavailable.',
  },
  organization: {
    name: 'Office',
    lead: 'Continue as an',
    description: 'Manage your team, post projects, and find the best talent.',
    action: 'Continue as Office',
    unavailable: 'Organization workspace onboarding is currently unavailable.',
  },
} as const;
