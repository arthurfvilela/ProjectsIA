import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';

import {
  AppSettings,
  BuiltinSoundKey,
  Routine,
  SoundAsset,
  SoundEventKey,
} from '../types/models';

// Registro estático exigido pelo bundler Metro do React Native para arquivos locais.
// Nomes com underscore (_) para compatibilidade total com `res/raw` do Android em notificações.
const BUILTIN_SOUND_SOURCES: Record<BuiltinSoundKey, number> = {
  'beep-short': require('../../assets/sounds/beep_short.wav'),
  'beep-go': require('../../assets/sounds/beep_go.wav'),
  whistle: require('../../assets/sounds/whistle.wav'),
  'boxing-bell': require('../../assets/sounds/boxing_bell.wav'),
  gong: require('../../assets/sounds/gong.wav'),
  'soft-chime': require('../../assets/sounds/soft_chime.wav'),
  'finish-fanfare': require('../../assets/sounds/finish_fanfare.wav'),
};

export const BUILTIN_WAV_FILENAMES: Record<BuiltinSoundKey, string> = {
  'beep-short': 'beep_short.wav',
  'beep-go': 'beep_go.wav',
  whistle: 'whistle.wav',
  'boxing-bell': 'boxing_bell.wav',
  gong: 'gong.wav',
  'soft-chime': 'soft_chime.wav',
  'finish-fanfare': 'finish_fanfare.wav',
};

export function getBuiltinWavFilename(soundId: string): string | null {
  return BUILTIN_WAV_FILENAMES[soundId as BuiltinSoundKey] ?? null;
}

export const BUILTIN_SOUNDS: SoundAsset[] = [
  {
    id: 'beep-short',
    label: 'Bip Curto (Tick)',
    description: 'Ideal para contagem 3-2-1.',
    isBuiltin: true,
    builtinKey: 'beep-short',
  },
  {
    id: 'beep-go',
    label: 'Bip Duplo (Vai!)',
    description: 'Dois bips ascendentes para iniciar exercício.',
    isBuiltin: true,
    builtinKey: 'beep-go',
  },
  {
    id: 'whistle',
    label: 'Apito de Árbitro',
    description: 'Ótimo para pausas e descanso rápido.',
    isBuiltin: true,
    builtinKey: 'whistle',
  },
  {
    id: 'boxing-bell',
    label: 'Sino de Boxe',
    description: 'Três batidas metálicas clássicas de round.',
    isBuiltin: true,
    builtinKey: 'boxing-bell',
  },
  {
    id: 'gong',
    label: 'Gongo Grave',
    description: 'Som profundo para descanso entre séries.',
    isBuiltin: true,
    builtinKey: 'gong',
  },
  {
    id: 'soft-chime',
    label: 'Sino Suave (Pomodoro)',
    description: 'Acorde calmo para foco, estudo ou meditação.',
    isBuiltin: true,
    builtinKey: 'soft-chime',
  },
  {
    id: 'finish-fanfare',
    label: 'Fanfarra Final',
    description: 'Arpejo alegre para fim da rotina.',
    isBuiltin: true,
    builtinKey: 'finish-fanfare',
  },
];

export const SOUND_EVENT_LABELS: Record<SoundEventKey, string> = {
  workStart: 'Início de exercício / foco',
  exerciseRestStart: 'Descanso entre exercícios',
  seriesRestStart: 'Descanso entre séries / round',
  countdownTick: 'Contagem regressiva (3-2-1)',
  routineDone: 'Fim da rotina',
};

export const SOUND_EVENT_ORDER: SoundEventKey[] = [
  'workStart',
  'exerciseRestStart',
  'seriesRestStart',
  'countdownTick',
  'routineDone',
];

// Cache de players nativos para evitar atraso ao disparar os mesmos bips repetidamente.
const playerCache = new Map<string, AudioPlayer>();

/**
 * Configura a sessão de áudio global do aparelho.
 * Quando `mixWithExternalAudio` está ligado (padrão), usamos 'duckOthers' para
 * tocar gongos/bips por cima do Spotify abaixando só um instante, sem pausar a música.
 */
export async function configureAudioMode(settings: AppSettings): Promise<void> {
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: settings.continueInBackground,
      interruptionMode: settings.mixWithExternalAudio
        ? 'duckOthers'
        : 'doNotMix',
    });
  } catch (error) {
    console.warn('Não foi possível configurar o modo de áudio:', error);
  }
}

export function resolveSoundIdForEvent(
  event: SoundEventKey,
  settings: AppSettings,
  routine?: Routine
): string {
  const override = routine?.sounds?.[event];
  if (override && override.trim().length > 0) {
    return override;
  }
  return settings.defaultSounds[event] ?? 'beep-short';
}

export function getSoundLabel(
  soundId: string,
  customSounds: SoundAsset[]
): string {
  const builtin = BUILTIN_SOUNDS.find((s) => s.id === soundId);
  if (builtin) return builtin.label;
  const custom = customSounds.find((s) => s.id === soundId);
  if (custom) return custom.label;
  return 'Bip Curto (padrão)';
}

function getOrCreatePlayer(
  soundId: string,
  customSounds: SoundAsset[]
): AudioPlayer | null {
  const existing = playerCache.get(soundId);
  if (existing) return existing;

  const builtin = BUILTIN_SOUNDS.find((s) => s.id === soundId);
  if (builtin?.builtinKey) {
    const player = createAudioPlayer(BUILTIN_SOUND_SOURCES[builtin.builtinKey], {
      keepAudioSessionActive: false,
    });
    playerCache.set(soundId, player);
    return player;
  }

  const custom = customSounds.find((s) => s.id === soundId);
  if (custom?.uri) {
    const customFile = new File(custom.uri);
    if (!customFile.exists) {
      return null;
    }
    const player = createAudioPlayer({ uri: custom.uri }, {
      keepAudioSessionActive: false,
    });
    playerCache.set(soundId, player);
    return player;
  }

  return null;
}

export async function playSoundById(
  soundId: string,
  customSounds: SoundAsset[]
): Promise<void> {
  try {
    let player = getOrCreatePlayer(soundId, customSounds);
    if (!player) {
      // Fallback seguro caso um áudio customizado tenha sido apagado do celular.
      player = getOrCreatePlayer('beep-short', customSounds);
    }
    if (!player) return;

    await player.seekTo(0);
    player.play();
  } catch (error) {
    console.warn('Falha ao reproduzir som:', soundId, error);
  }
}

export function releaseCachedPlayer(soundId: string): void {
  const player = playerCache.get(soundId);
  if (!player) return;
  try {
    player.remove();
  } catch {
    // Ignora erro caso o player já tenha sido descartado pelo sistema.
  }
  playerCache.delete(soundId);
}

/**
 * Abre o seletor nativo de áudio (.mp3/.wav/etc.) e copia o arquivo escolhido
 * para a pasta permanente do app (`Paths.document/custom-sounds`) para não sumir
 * quando o Android limpar o cache.
 */
export async function importCustomSoundFile(): Promise<SoundAsset | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'audio/*',
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const safeDir = new Directory(Paths.document, 'custom-sounds');
  if (!safeDir.exists) {
    safeDir.create({ idempotent: true, intermediates: true });
  }

  const originalName = asset.name || `som-${Date.now()}.mp3`;
  const dotIndex = originalName.lastIndexOf('.');
  const extension = dotIndex >= 0 ? originalName.slice(dotIndex).toLowerCase() : '.mp3';
  const baseLabel = dotIndex >= 0 ? originalName.slice(0, dotIndex) : originalName;
  const sanitizedSlug = baseLabel
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32) || 'audio';

  const id = `custom-${Date.now()}`;
  const destFile = new File(safeDir, `${id}-${sanitizedSlug}${extension}`);
  const sourceFile = new File(asset.uri);
  await sourceFile.copy(destFile, { overwrite: true });

  return {
    id,
    label: baseLabel.slice(0, 40) || 'Áudio personalizado',
    description: `Arquivo importado (${extension.replace('.', '').toUpperCase()})`,
    isBuiltin: false,
    uri: destFile.uri,
  };
}

export async function deleteCustomSoundFile(sound: SoundAsset): Promise<void> {
  releaseCachedPlayer(sound.id);
  if (!sound.uri) return;
  try {
    const file = new File(sound.uri);
    if (file.exists) {
      file.delete();
    }
  } catch (error) {
    console.warn('Não foi possível apagar o arquivo de som:', error);
  }
}
