/**
 * Which model services the application knows about. Only Google Gemini is implemented; the
 * others are named so the settings can show them honestly as unavailable.
 */
import { embeddingModels, freeTierModels } from './ai.config.js';

export type ProviderInfo = {
  id: 'gemini' | 'openai' | 'anthropic' | 'self-hosted';
  name: string;
  implemented: boolean;
  capabilities: {
    streaming: boolean;
    functionCalling: boolean;
    systemInstruction: boolean;
    temperature: boolean;
    embeddings: boolean;
  };
  models: readonly string[];
  embeddingModels: readonly string[];
};

const none = {
  streaming: false,
  functionCalling: false,
  systemInstruction: false,
  temperature: false,
  embeddings: false,
};

export const providerCatalog: readonly ProviderInfo[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    implemented: true,
    capabilities: {
      streaming: true,
      functionCalling: true,
      systemInstruction: true,
      temperature: true,
      embeddings: true,
    },
    models: freeTierModels,
    embeddingModels,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    implemented: false,
    capabilities: none,
    models: [],
    embeddingModels: [],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    implemented: false,
    capabilities: none,
    models: [],
    embeddingModels: [],
  },
  {
    id: 'self-hosted',
    name: 'Self-hosted model',
    implemented: false,
    capabilities: none,
    models: [],
    embeddingModels: [],
  },
];
