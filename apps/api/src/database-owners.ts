export const databaseOwners = [
  'marketplace',
  'professional_network',
  'messenger',
  'custom_ai',
  'identity',
  'organizations',
  'authorization',
  'verification',
  'billing',
  'payments',
  'financial_ledger',
  'storage',
  'notifications',
  'ai_gateway',
  'search',
  'trust_safety',
  'audit',
  'admin_operations',
  'support',
  'platform_config',
] as const;

export type DatabaseOwner = (typeof databaseOwners)[number];
