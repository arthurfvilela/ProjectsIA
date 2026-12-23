import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  BUILTIN_SOUNDS,
  configureAudioMode,
  deleteCustomSoundFile,
  importCustomSoundFile,
  playSoundById,
  resolveSoundIdForEvent,
} from '../audio/soundEngine';
import {
  DEFAULT_ROUTINES,
  DEFAULT_SETTINGS,
  createEmptyRoutineDraft,
} from '../data/defaultRoutines';
import {
  loadPersistedState,
  saveCustomSounds,
  saveHistory,
  saveRoutines,
  saveSettings,
} from '../storage/appStorage';
import { DEFAULT_PHASE_COLORS } from '../theme/colors';
import {
  AppSettings,
  HistoryEntry,
  Routine,
  SoundAsset,
  SoundEventKey,
} from '../types/models';

interface AppContextValue {
  isReady: boolean;
  routines: Routine[];
  settings: AppSettings;
  customSounds: SoundAsset[];
  allSounds: SoundAsset[];
  history: HistoryEntry[];
  activeRoutineId: string;
  activeRoutine: Routine | undefined;
  editingRoutine: Routine;
  selectRoutineForTimer: (routineId: string) => void;
  startEditingRoutine: (routineId: string) => void;
  startNewRoutine: () => void;
  saveRoutine: (routine: Routine) => void;
  duplicateRoutine: (routineId: string) => Routine | null;
  deleteRoutine: (routineId: string) => void;
  addHistoryEntry: (entry: HistoryEntry) => void;
  updateHistoryEntry: (entry: HistoryEntry) => void;
  deleteHistoryEntry: (id: string) => void;
  updateSettings: (updater: Partial<AppSettings>) => void;
  updatePhaseColor: (phase: keyof AppSettings['phaseColors'], hex: string) => void;
  resetAppearance: () => void;
  importCustomSound: () => Promise<SoundAsset | null>;
  deleteCustomSound: (soundId: string) => Promise<void>;
  previewSound: (soundId: string) => Promise<void>;
  playEventSound: (event: SoundEventKey, routine?: Routine) => void;
  applyImportedBackup: (data: {
    routines: Routine[];
    settings?: Partial<AppSettings>;
    history?: HistoryEntry[];
  }) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [routines, setRoutines] = useState<Routine[]>(DEFAULT_ROUTINES);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [customSounds, setCustomSounds] = useState<SoundAsset[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [activeRoutineId, setActiveRoutineId] = useState<string>(
    DEFAULT_ROUTINES[0].id
  );
  const [editingRoutine, setEditingRoutine] = useState<Routine>(
    DEFAULT_ROUTINES[1] ?? DEFAULT_ROUTINES[0]
  );

  // Hidrata rotinas, configurações e sons importados do armazenamento offline ao abrir o app.
  useEffect(() => {
    let mounted = true;
    (async () => {
      const loaded = await loadPersistedState();
      if (!mounted) return;
      setRoutines(loaded.routines);
      setSettings(loaded.settings);
      setCustomSounds(loaded.customSounds);
      setHistory(loaded.history);
      setActiveRoutineId(loaded.routines[0]?.id ?? DEFAULT_ROUTINES[0].id);
      setEditingRoutine(loaded.routines[0] ?? createEmptyRoutineDraft());
      await configureAudioMode(loaded.settings);
      setIsReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Sempre que mixWithExternalAudio ou continueInBackground mudarem, reaplica a sessão de áudio.
  useEffect(() => {
    if (!isReady) return;
    configureAudioMode(settings);
    saveSettings(settings).catch((err) =>
      console.warn('Erro ao salvar configurações:', err)
    );
  }, [settings, isReady]);

  useEffect(() => {
    if (!isReady) return;
    saveRoutines(routines).catch((err) =>
      console.warn('Erro ao salvar rotinas:', err)
    );
  }, [routines, isReady]);

  useEffect(() => {
    if (!isReady) return;
    saveCustomSounds(customSounds).catch((err) =>
      console.warn('Erro ao salvar sons customizados:', err)
    );
  }, [customSounds, isReady]);

  useEffect(() => {
    if (!isReady) return;
    saveHistory(history).catch((err) =>
      console.warn('Erro ao salvar histórico:', err)
    );
  }, [history, isReady]);

  const allSounds = useMemo(
    () => [...BUILTIN_SOUNDS, ...customSounds],
    [customSounds]
  );

  const activeRoutine = useMemo(
    () => routines.find((r) => r.id === activeRoutineId) ?? routines[0],
    [routines, activeRoutineId]
  );

  const selectRoutineForTimer = useCallback((routineId: string) => {
    setActiveRoutineId(routineId);
  }, []);

  const startEditingRoutine = useCallback(
    (routineId: string) => {
      const found = routines.find((r) => r.id === routineId);
      if (found) {
        // Cria uma cópia profunda simples para evitar mutações acidentais antes de salvar.
        setEditingRoutine(JSON.parse(JSON.stringify(found)) as Routine);
      }
    },
    [routines]
  );

  const startNewRoutine = useCallback(() => {
    setEditingRoutine(createEmptyRoutineDraft());
  }, []);

  const saveRoutine = useCallback((routine: Routine) => {
    const stamped: Routine = { ...routine, updatedAt: Date.now() };
    setRoutines((prev) => {
      const exists = prev.some((r) => r.id === stamped.id);
      if (exists) {
        return prev.map((r) => (r.id === stamped.id ? stamped : r));
      }
      return [stamped, ...prev];
    });
    setEditingRoutine(JSON.parse(JSON.stringify(stamped)) as Routine);
    setActiveRoutineId(stamped.id);
  }, []);

  const duplicateRoutine = useCallback(
    (routineId: string): Routine | null => {
      const found = routines.find((r) => r.id === routineId);
      if (!found) return null;
      const stamp = Date.now();
      const copy = JSON.parse(JSON.stringify(found)) as Routine;
      copy.id = `routine-${stamp}`;
      copy.name = `${found.name} (cópia)`;
      copy.updatedAt = stamp;
      setRoutines((prev) => [copy, ...prev]);
      return copy;
    },
    [routines]
  );

  const deleteRoutine = useCallback((routineId: string) => {
    setRoutines((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((r) => r.id !== routineId);
      setActiveRoutineId((current) =>
        current === routineId ? next[0].id : current
      );
      return next;
    });
  }, []);

  const addHistoryEntry = useCallback((entry: HistoryEntry) => {
    setHistory((prev) => [entry, ...prev].sort((a, b) => b.startedAt - a.startedAt));
  }, []);

  const updateHistoryEntry = useCallback((entry: HistoryEntry) => {
    setHistory((prev) =>
      prev
        .map((item) => (item.id === entry.id ? entry : item))
        .sort((a, b) => b.startedAt - a.startedAt)
    );
  }, []);

  const deleteHistoryEntry = useCallback((id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const updateSettings = useCallback((updater: Partial<AppSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...updater,
      phaseColors: updater.phaseColors
        ? { ...prev.phaseColors, ...updater.phaseColors }
        : prev.phaseColors,
      defaultSounds: updater.defaultSounds
        ? { ...prev.defaultSounds, ...updater.defaultSounds }
        : prev.defaultSounds,
    }));
  }, []);

  const updatePhaseColor = useCallback(
    (phase: keyof AppSettings['phaseColors'], hex: string) => {
      setSettings((prev) => ({
        ...prev,
        phaseColors: { ...prev.phaseColors, [phase]: hex },
      }));
    },
    []
  );

  const resetAppearance = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      themeStyle: 'dark-high-contrast',
      phaseColors: { ...DEFAULT_PHASE_COLORS },
    }));
  }, []);

  const importCustomSound = useCallback(async (): Promise<SoundAsset | null> => {
    const asset = await importCustomSoundFile();
    if (!asset) return null;
    setCustomSounds((prev) => [asset, ...prev]);
    return asset;
  }, []);

  const deleteCustomSound = useCallback(
    async (soundId: string) => {
      const target = customSounds.find((s) => s.id === soundId);
      if (!target) return;
      await deleteCustomSoundFile(target);
      setCustomSounds((prev) => prev.filter((s) => s.id !== soundId));

      // Se algum evento global estiver apontando para o som removido, volta ao padrão.
      setSettings((prev) => {
        const nextDefaults = { ...prev.defaultSounds };
        (Object.keys(nextDefaults) as SoundEventKey[]).forEach((key) => {
          if (nextDefaults[key] === soundId) {
            nextDefaults[key] = DEFAULT_SETTINGS.defaultSounds[key];
          }
        });
        return { ...prev, defaultSounds: nextDefaults };
      });
    },
    [customSounds]
  );

  const previewSound = useCallback(
    async (soundId: string) => {
      await playSoundById(soundId, customSounds);
    },
    [customSounds]
  );

  const playEventSound = useCallback(
    (event: SoundEventKey, routine?: Routine) => {
      const soundId = resolveSoundIdForEvent(event, settings, routine);
      playSoundById(soundId, customSounds).catch(() => {});
    },
    [settings, customSounds]
  );

  const applyImportedBackup = useCallback(
    (data: {
      routines: Routine[];
      settings?: Partial<AppSettings>;
      history?: HistoryEntry[];
    }) => {
      setRoutines(data.routines);
      setActiveRoutineId(data.routines[0]?.id ?? DEFAULT_ROUTINES[0].id);
      setEditingRoutine(
        JSON.parse(JSON.stringify(data.routines[0] ?? createEmptyRoutineDraft())) as Routine
      );
      if (data.history) {
        setHistory(data.history);
      }
      if (data.settings) {
        setSettings((prev) => ({
          ...prev,
          ...data.settings,
          phaseColors: {
            ...prev.phaseColors,
            ...(data.settings?.phaseColors ?? {}),
          },
          defaultSounds: {
            ...prev.defaultSounds,
            ...(data.settings?.defaultSounds ?? {}),
          },
        }));
      }
    },
    []
  );

  const value = useMemo<AppContextValue>(
    () => ({
      isReady,
      routines,
      settings,
      customSounds,
      allSounds,
      history,
      activeRoutineId,
      activeRoutine,
      editingRoutine,
      selectRoutineForTimer,
      startEditingRoutine,
      startNewRoutine,
      saveRoutine,
      duplicateRoutine,
      deleteRoutine,
      addHistoryEntry,
      updateHistoryEntry,
      deleteHistoryEntry,
      updateSettings,
      updatePhaseColor,
      resetAppearance,
      importCustomSound,
      deleteCustomSound,
      previewSound,
      playEventSound,
      applyImportedBackup,
    }),
    [
      isReady,
      routines,
      settings,
      customSounds,
      allSounds,
      history,
      activeRoutineId,
      activeRoutine,
      editingRoutine,
      selectRoutineForTimer,
      startEditingRoutine,
      startNewRoutine,
      saveRoutine,
      duplicateRoutine,
      deleteRoutine,
      addHistoryEntry,
      updateHistoryEntry,
      deleteHistoryEntry,
      updateSettings,
      updatePhaseColor,
      resetAppearance,
      importCustomSound,
      deleteCustomSound,
      previewSound,
      playEventSound,
      applyImportedBackup,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext deve ser usado dentro de <AppProvider>.');
  }
  return ctx;
}
