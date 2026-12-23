import { DarkTheme, DefaultTheme, Theme } from '@react-navigation/native';

import { AppSettings } from '../types/models';
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from './colors';

export interface ResolvedAppTheme {
  isLight: boolean;
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  primary: string;
  danger: string;
  statusBarStyle: 'light' | 'dark';
  navigationTheme: Theme;
}

/**
 * Converte as preferências do usuário em tokens visuais consistentes para todo o app.
 * No modo 'full-color', apenas a tela ativa do cronômetro pinta o fundo inteiro com a cor da fase;
 * o restante da interface mantém o visual escuro de alto contraste.
 */
export function resolveAppTheme(settings: AppSettings): ResolvedAppTheme {
  const isLight = settings.themeStyle === 'minimal-light';
  const palette = isLight ? DEFAULT_LIGHT_THEME : DEFAULT_DARK_THEME;
  const baseNav = isLight ? DefaultTheme : DarkTheme;

  const navigationTheme: Theme = {
    ...baseNav,
    colors: {
      ...baseNav.colors,
      primary: settings.phaseColors.work || palette.primary,
      background: palette.background,
      card: palette.surface,
      text: palette.textPrimary,
      border: palette.border,
      notification: settings.phaseColors.work || palette.primary,
    },
  };

  return {
    isLight,
    background: palette.background,
    surface: palette.surface,
    surfaceElevated: palette.surfaceElevated,
    border: palette.border,
    textPrimary: palette.textPrimary,
    textSecondary: palette.textSecondary,
    textMuted: palette.textMuted,
    primary: settings.phaseColors.work || palette.primary,
    danger: palette.danger,
    statusBarStyle: isLight ? 'dark' : 'light',
    navigationTheme,
  };
}

/**
 * Calcula automaticamente se texto escuro (#0B0E14) ou claro (#FFFFFF) tem melhor
 * contraste sobre uma cor hexadecimal (essencial no modo 'Tela Colorida').
 */
export function getContrastTextColor(hexColor: string): '#0B0E14' | '#FFFFFF' {
  const clean = hexColor.replace('#', '');
  if (clean.length !== 6) return '#FFFFFF';

  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

  const luminance =
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

  return luminance > 0.42 ? '#0B0E14' : '#FFFFFF';
}
