import { PhaseType } from '../types/models';

// Paletas centrais do aplicativo.
// Separar cores em um único arquivo permite alternar temas (Escuro / Claro / Tela Colorida)
// e deixar o usuário escolher cores próprias para cada fase.

export const DEFAULT_DARK_THEME = {
  background: '#0B0E14',
  surface: '#151A24',
  surfaceElevated: '#1E2534',
  border: '#273145',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  primary: '#22C55E',
  danger: '#EF4444',
} as const;

export const DEFAULT_LIGHT_THEME = {
  background: '#F4F6FA',
  surface: '#FFFFFF',
  surfaceElevated: '#EAEFF7',
  border: '#D6DFEB',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  primary: '#16A34A',
  danger: '#DC2626',
} as const;

export const DEFAULT_PHASE_COLORS: Record<PhaseType, string> = {
  prep: '#EAB308', // Amarelo — Preparação
  work: '#22C55E', // Verde — Exercício / Foco
  exerciseRest: '#F97316', // Laranja — Descanso entre exercícios
  seriesRest: '#38BDF8', // Azul — Descanso entre séries
  done: '#A855F7', // Roxo — Concluído
};

export const PHASE_LABELS: Record<PhaseType, string> = {
  prep: 'Preparação',
  work: 'Exercício / Foco',
  exerciseRest: 'Descanso (exercício)',
  seriesRest: 'Descanso (série)',
  done: 'Concluído',
};

export const PHASE_SHORT_LABELS: Record<PhaseType, string> = {
  prep: 'PREPARAÇÃO',
  work: 'AÇÃO / FOCO',
  exerciseRest: 'DESCANSO',
  seriesRest: 'DESCANSO DE SÉRIE',
  done: 'CONCLUÍDO',
};

// 10 cores selecionáveis pelo usuário em Ajustes > Aparência.
export const PHASE_COLOR_PALETTE: { label: string; hex: string }[] = [
  { label: 'Verde', hex: '#22C55E' },
  { label: 'Esmeralda', hex: '#10B981' },
  { label: 'Azul Céu', hex: '#38BDF8' },
  { label: 'Azul', hex: '#3B82F6' },
  { label: 'Índigo', hex: '#6366F1' },
  { label: 'Roxo', hex: '#A855F7' },
  { label: 'Rosa', hex: '#EC4899' },
  { label: 'Vermelho', hex: '#EF4444' },
  { label: 'Laranja', hex: '#F97316' },
  { label: 'Amarelo', hex: '#EAB308' },
];
