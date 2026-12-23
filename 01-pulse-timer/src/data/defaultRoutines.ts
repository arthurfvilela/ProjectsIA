import { DEFAULT_PHASE_COLORS } from '../theme/colors';
import { AppSettings, Routine } from '../types/models';

// Configurações iniciais exatamente como combinado:
// tela sempre acesa, continua contando em segundo plano e não pausa o Spotify.
export const DEFAULT_SETTINGS: AppSettings = {
  keepScreenAwake: true,
  continueInBackground: true,
  mixWithExternalAudio: true,
  countdownBeeps: true,
  hapticsEnabled: true,
  showTimerNotification: true,
  backgroundSoundAlerts: true,
  themeStyle: 'dark-high-contrast',
  phaseColors: { ...DEFAULT_PHASE_COLORS },
  defaultSounds: {
    workStart: 'beep-go',
    exerciseRestStart: 'whistle',
    seriesRestStart: 'gong',
    countdownTick: 'beep-short',
    routineDone: 'finish-fanfare',
  },
};

export const DEFAULT_ROUTINES: Routine[] = [
  {
    id: 'demo-rapido-45s',
    name: 'Teste Rápido (Demo)',
    category: 'Treino',
    prepSec: 3,
    updatedAt: 1700000000001,
    blocks: [
      {
        id: 'demo-b1',
        name: 'Mini Circuito',
        seriesCount: 2,
        restBetweenExercisesSec: 4,
        restBetweenSeriesSec: 6,
        exercises: [
          { id: 'demo-e1', name: 'Polichinelo (teste)', durationSec: 6 },
          { id: 'demo-e2', name: 'Agachamento (teste)', durationSec: 6 },
        ],
      },
    ],
  },
  {
    id: 'hiit-4x5',
    name: 'HIIT 4×5',
    category: 'Treino',
    prepSec: 10,
    updatedAt: 1700000000002,
    blocks: [
      {
        id: 'hiit-b1',
        name: 'Circuito Principal',
        seriesCount: 4,
        restBetweenExercisesSec: 15,
        restBetweenSeriesSec: 60,
        exercises: [
          { id: 'hiit-e1', name: 'Polichinelo', durationSec: 40 },
          { id: 'hiit-e2', name: 'Agachamento', durationSec: 40 },
          { id: 'hiit-e3', name: 'Flexão de braço', durationSec: 40 },
          { id: 'hiit-e4', name: 'Escalador (Mountain Climber)', durationSec: 40 },
          { id: 'hiit-e5', name: 'Prancha abdominal', durationSec: 40 },
        ],
      },
    ],
  },
  {
    id: 'boxe-6-rounds',
    name: 'Boxe 6 Rounds',
    category: 'Luta',
    prepSec: 5,
    updatedAt: 1700000000003,
    sounds: {
      workStart: 'boxing-bell',
      seriesRestStart: 'gong',
      routineDone: 'boxing-bell',
    },
    blocks: [
      {
        id: 'boxe-b1',
        name: 'Rounds de Sombra / Saco',
        seriesCount: 6,
        restBetweenExercisesSec: 0,
        restBetweenSeriesSec: 60,
        exercises: [{ id: 'boxe-e1', name: 'Round de Boxe', durationSec: 180 }],
      },
    ],
  },
  {
    id: 'pomodoro-classico',
    name: 'Pomodoro Clássico',
    category: 'Foco',
    prepSec: 0,
    updatedAt: 1700000000004,
    sounds: {
      workStart: 'soft-chime',
      seriesRestStart: 'soft-chime',
      routineDone: 'finish-fanfare',
    },
    blocks: [
      {
        id: 'pomo-b1',
        name: 'Sessão de Foco',
        seriesCount: 4,
        restBetweenExercisesSec: 0,
        restBetweenSeriesSec: 300,
        exercises: [{ id: 'pomo-e1', name: 'Foco Profundo', durationSec: 1500 }],
      },
    ],
  },
];

export function createEmptyRoutineDraft(): Routine {
  const stamp = Date.now();
  return {
    id: `routine-${stamp}`,
    name: 'Nova Rotina',
    category: 'Treino',
    prepSec: 10,
    updatedAt: stamp,
    blocks: [
      {
        id: `block-${stamp}`,
        name: 'Bloco Principal',
        seriesCount: 3,
        restBetweenExercisesSec: 15,
        restBetweenSeriesSec: 45,
        exercises: [
          { id: `ex-${stamp}-1`, name: 'Exercício 1', durationSec: 40 },
          { id: `ex-${stamp}-2`, name: 'Exercício 2', durationSec: 40 },
        ],
      },
    ],
  };
}
