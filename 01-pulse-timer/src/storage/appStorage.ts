import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { DEFAULT_ROUTINES, DEFAULT_SETTINGS } from '../data/defaultRoutines';
import {
  AppSettings,
  BackupPayload,
  HistoryEntry,
  Routine,
  SoundAsset,
} from '../types/models';

const STORAGE_KEYS = {
  routines: '@pulse-timer/routines/v1',
  settings: '@pulse-timer/settings/v1',
  customSounds: '@pulse-timer/custom-sounds/v1',
  history: '@pulse-timer/history/v1',
} as const;

export interface PersistedState {
  routines: Routine[];
  settings: AppSettings;
  customSounds: SoundAsset[];
  history: HistoryEntry[];
}

function mergeSettings(partial?: Partial<AppSettings> | null): AppSettings {
  if (!partial || typeof partial !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      phaseColors: { ...DEFAULT_SETTINGS.phaseColors },
      defaultSounds: { ...DEFAULT_SETTINGS.defaultSounds },
    };
  }

  return {
    ...DEFAULT_SETTINGS,
    ...partial,
    phaseColors: {
      ...DEFAULT_SETTINGS.phaseColors,
      ...(partial.phaseColors ?? {}),
    },
    defaultSounds: {
      ...DEFAULT_SETTINGS.defaultSounds,
      ...(partial.defaultSounds ?? {}),
    },
  };
}

export async function loadPersistedState(): Promise<PersistedState> {
  try {
    const [routinesRaw, settingsRaw, soundsRaw, historyRaw] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEYS.routines),
      AsyncStorage.getItem(STORAGE_KEYS.settings),
      AsyncStorage.getItem(STORAGE_KEYS.customSounds),
      AsyncStorage.getItem(STORAGE_KEYS.history),
    ]);

    const parsedRoutines = routinesRaw ? (JSON.parse(routinesRaw) as unknown) : null;
    const routines =
      Array.isArray(parsedRoutines) && parsedRoutines.length > 0
        ? (parsedRoutines as Routine[]).filter(isValidRoutine)
        : DEFAULT_ROUTINES;

    const parsedSettings = settingsRaw
      ? (JSON.parse(settingsRaw) as Partial<AppSettings>)
      : null;

    const parsedSounds = soundsRaw ? (JSON.parse(soundsRaw) as unknown) : null;
    const customSounds = Array.isArray(parsedSounds)
      ? (parsedSounds as SoundAsset[]).filter(
          (s) => s && typeof s.id === 'string' && typeof s.label === 'string' && !s.isBuiltin
        )
      : [];

    const parsedHistory = historyRaw ? (JSON.parse(historyRaw) as unknown) : null;
    const history = Array.isArray(parsedHistory)
      ? (parsedHistory as HistoryEntry[]).filter(isValidHistoryEntry)
      : [];

    return {
      routines: routines.length > 0 ? routines : DEFAULT_ROUTINES,
      settings: mergeSettings(parsedSettings),
      customSounds,
      history,
    };
  } catch (error) {
    console.warn('Erro ao carregar dados locais; usando padrões:', error);
    return {
      routines: DEFAULT_ROUTINES,
      settings: mergeSettings(null),
      customSounds: [],
      history: [],
    };
  }
}

export async function saveRoutines(routines: Routine[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.routines, JSON.stringify(routines));
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
}

export async function saveCustomSounds(sounds: SoundAsset[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.customSounds, JSON.stringify(sounds));
}

export async function saveHistory(history: HistoryEntry[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history));
}

function isValidHistoryEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const h = value as Record<string, unknown>;
  return (
    typeof h.id === 'string' &&
    typeof h.routineName === 'string' &&
    typeof h.startedAt === 'number' &&
    typeof h.completedDurationSec === 'number' &&
    (h.status === 'completed' || h.status === 'partial' || h.status === 'cancelled')
  );
}

function isValidRoutine(value: unknown): value is Routine {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string') {
    return false;
  }
  if (!Array.isArray(candidate.blocks) || candidate.blocks.length === 0) {
    return false;
  }
  return candidate.blocks.every((block) => {
    if (!block || typeof block !== 'object') return false;
    const b = block as Record<string, unknown>;
    return (
      typeof b.id === 'string' &&
      typeof b.seriesCount === 'number' &&
      Array.isArray(b.exercises) &&
      b.exercises.length > 0
    );
  });
}

/**
 * Gera um arquivo JSON legível com todas as rotinas e configurações
 * e abre o menu nativo de compartilhamento do Android (Drive, WhatsApp, Arquivos, etc.).
 */
export async function exportBackupToJson(
  routines: Routine[],
  settings: AppSettings,
  history: HistoryEntry[] = []
): Promise<boolean> {
  const payload: BackupPayload = {
    schemaVersion: 1,
    app: 'BalanceTimer',
    exportedAt: new Date().toISOString(),
    routines,
    settings,
    history,
  };

  const dateStamp = new Date().toISOString().slice(0, 10);
  const backupFile = new File(Paths.cache, `balancetimer-backup-${dateStamp}.json`);
  if (!backupFile.exists) {
    backupFile.create({ overwrite: true });
  }
  await backupFile.write(JSON.stringify(payload, null, 2));

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    return false;
  }

  await Sharing.shareAsync(backupFile.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Exportar backup do BalanceTimer',
    UTI: 'public.json',
  });
  return true;
}

/**
 * Abre o seletor de arquivos para importar um backup `.json`,
 * validando a estrutura antes de alterar qualquer dado salvo.
 */
export async function importBackupFromJson(): Promise<{
  routines: Routine[];
  settings?: Partial<AppSettings>;
  history?: HistoryEntry[];
} | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const pickedFile = new File(result.assets[0].uri);
  const rawText = await pickedFile.text();
  const parsed = JSON.parse(rawText) as unknown;

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Arquivo JSON inválido.');
  }

  const payload = parsed as Partial<BackupPayload>;
  if (!Array.isArray(payload.routines)) {
    throw new Error('Este arquivo não contém uma lista de rotinas válida.');
  }

  const validRoutines = payload.routines.filter(isValidRoutine);
  if (validRoutines.length === 0) {
    throw new Error('Nenhuma rotina válida foi encontrada no arquivo.');
  }

  const validHistory = Array.isArray(payload.history)
    ? payload.history.filter(isValidHistoryEntry)
    : undefined;

  return {
    routines: validRoutines,
    settings: payload.settings,
    history: validHistory,
  };
}
