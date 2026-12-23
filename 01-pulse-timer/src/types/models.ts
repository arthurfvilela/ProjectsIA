import type { NavigatorScreenParams } from '@react-navigation/native';

// Modelos centrais do BalanceTimer.
// Tudo no app — treinos HIIT, rounds de luta, Pomodoro ou rotinas livres —
// é representado pela mesma estrutura: Preparação + lista de Blocos -> Linha do Tempo.

export type PhaseType =
  | 'prep'
  | 'work'
  | 'exerciseRest'
  | 'seriesRest'
  | 'done';

export type SoundEventKey =
  | 'workStart'
  | 'exerciseRestStart'
  | 'seriesRestStart'
  | 'countdownTick'
  | 'routineDone';

export type BuiltinSoundKey =
  | 'beep-short'
  | 'beep-go'
  | 'whistle'
  | 'boxing-bell'
  | 'gong'
  | 'soft-chime'
  | 'finish-fanfare';

export interface SoundAsset {
  id: string;
  label: string;
  description: string;
  isBuiltin: boolean;
  builtinKey?: BuiltinSoundKey;
  /** URI local persistida (para áudios .mp3/.wav importados pelo usuário). */
  uri?: string;
}

/** Permite sobrescrever sons específicos em uma rotina (ex: sino no Boxe, sino suave no Pomodoro). */
export type RoutineSoundMap = Partial<Record<SoundEventKey, string>>;

export interface ExerciseStep {
  id: string;
  name: string;
  durationSec: number;
}

export interface RoutineBlock {
  id: string;
  name: string;
  seriesCount: number;
  exercises: ExerciseStep[];
  restBetweenExercisesSec: number;
  restBetweenSeriesSec: number;
}

export type RoutineCategory = 'Treino' | 'Luta' | 'Foco' | 'Outro';

export interface Routine {
  id: string;
  name: string;
  category: RoutineCategory;
  prepSec: number;
  blocks: RoutineBlock[];
  sounds?: RoutineSoundMap;
  updatedAt: number;
}

/**
 * Uma etapa linear compilada a partir dos blocos da rotina.
 * O motor do cronômetro só precisa percorrer este array simples!
 */
export interface TimelineStep {
  index: number;
  phase: Exclude<PhaseType, 'done'>;
  title: string;
  subtitle: string;
  durationSec: number;
  blockName: string;
  blockIndex: number;
  totalBlocks: number;
  seriesIndex: number;
  totalSeries: number;
  exerciseIndex: number;
  totalExercises: number;
  soundEvent: SoundEventKey;
}

export type ThemeStyle =
  | 'dark-high-contrast'
  | 'minimal-light'
  | 'full-color';

export type HistoryStatus = 'completed' | 'partial' | 'cancelled';

export interface HistoryEntry {
  id: string;
  routineId: string;
  routineName: string;
  category: RoutineCategory;
  startedAt: number;
  finishedAt: number;
  plannedDurationSec: number;
  completedDurationSec: number;
  completedWorkSteps: number;
  totalWorkSteps: number;
  status: HistoryStatus;
  notes: string;
}

export interface AppSettings {
  keepScreenAwake: boolean;
  continueInBackground: boolean;
  mixWithExternalAudio: boolean;
  countdownBeeps: boolean;
  hapticsEnabled: boolean;
  showTimerNotification: boolean;
  backgroundSoundAlerts: boolean;
  themeStyle: ThemeStyle;
  phaseColors: Record<PhaseType, string>;
  defaultSounds: Record<SoundEventKey, string>;
}

export interface BackupPayload {
  schemaVersion: 1;
  app: 'BalanceTimer' | 'PulseTimer';
  exportedAt: string;
  routines: Routine[];
  settings?: Partial<AppSettings>;
  history?: HistoryEntry[];
}

export type MainTabParamList = {
  Rotinas: undefined;
  Cronômetro: undefined;
  Histórico: undefined;
  Ajustes: undefined;
};

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  Editor: { mode?: 'create' | 'edit' } | undefined;
};
