import type { AppSettings, InspectorItemKey } from '../types/models';

export const DEFAULT_INSPECTOR_ORDER: InspectorItemKey[] = [
  'translation',
  'contextAi',
  'definition',
  'wikipedia',
  'webSearch',
  'pronunciation',
  'saveVocab',
];

export const DEFAULT_SETTINGS: AppSettings = {
  defaultTargetLanguage: 'pt',
  theme: 'system',
  accentColor: '#10b981',
  fontFamily: 'serif',
  fontSize: 19,
  lineHeight: 1.75,
  maxReadingWidth: 740,
  searchEngine: 'google',
  desktopInspectorMode: 'split',
  mobileInspectorMode: 'bottom-sheet',
  inspectorSections: DEFAULT_INSPECTOR_ORDER.map((key) => ({ key, enabled: true })),
  autoLoadContextAi: true,
  economyMode: true,
  autoIndexOnUpload: true,
  aiConfig: {
    provider: 'free-smart',
    apiKey: '',
    model: 'gemini-2.5-flash',
    customEndpoint: '',
  },
};
