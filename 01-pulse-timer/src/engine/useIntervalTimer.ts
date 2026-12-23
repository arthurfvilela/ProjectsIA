import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';

import {
  cancelScheduledTimerNotifications,
  dismissOngoingTimerNotification,
  ensureNotificationSetup,
  scheduleBackgroundStepNotifications,
  setNotificationAppForegroundState,
  showOngoingTimerNotification,
} from '../notifications/timerNotifications';
import {
  AppSettings,
  HistoryEntry,
  HistoryStatus,
  Routine,
  SoundEventKey,
  TimelineStep,
} from '../types/models';
import {
  compileRoutineToTimeline,
  getTimelineTotalSeconds,
} from './timelineCompiler';

export type TimerStatus = 'idle' | 'running' | 'paused' | 'completed';

const KEEP_AWAKE_TAG = 'pulse-timer-active-session';

interface UseIntervalTimerResult {
  status: TimerStatus;
  timeline: TimelineStep[];
  currentStepIndex: number;
  currentStep: TimelineStep | undefined;
  nextStep: TimelineStep | undefined;
  remainingMs: number;
  stepProgress: number;
  totalRoutineSec: number;
  totalRemainingSec: number;
  hasProgress: boolean;
  start: () => void;
  pause: () => void;
  toggle: () => void;
  skipNext: () => void;
  skipPrev: () => void;
  reset: () => void;
  jumpToStep: (index: number) => void;
  buildHistoryEntry: (entryStatus: HistoryStatus) => HistoryEntry | null;
}

/**
 * Motor principal do cronômetro baseado em timestamp real (`Date.now()`).
 *
 * Também gerencia:
 * - Notificação fixa na aba de notificações do Android com fase, término e próximo passo.
 * - Agendamento nativo de alertas com som ao ir para segundo plano (para apitar em outros apps).
 * - Contagem automática de tempo realizado e etapas concluídas para o Histórico.
 */
export function useIntervalTimer(
  routine: Routine | undefined,
  settings: AppSettings,
  onEventSound: (event: SoundEventKey, routine?: Routine) => void,
  onSessionCompleted?: (entry: HistoryEntry) => void
): UseIntervalTimerResult {
  const timeline = useMemo(
    () => (routine ? compileRoutineToTimeline(routine) : []),
    [routine]
  );

  const totalRoutineSec = useMemo(
    () => getTimelineTotalSeconds(timeline),
    [timeline]
  );

  const totalWorkSteps = useMemo(
    () => timeline.filter((s) => s.phase === 'work').length,
    [timeline]
  );

  const [status, setStatus] = useState<TimerStatus>('idle');
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [remainingMs, setRemainingMs] = useState(
    (timeline[0]?.durationSec ?? 0) * 1000
  );
  const [hasProgress, setHasProgress] = useState(false);

  const statusRef = useRef<TimerStatus>('idle');
  const stepIndexRef = useRef(0);
  const stepEndAtRef = useRef<number | null>(null);
  const remainingMsRef = useRef((timeline[0]?.durationSec ?? 0) * 1000);
  const lastCountdownBeepRef = useRef<number | null>(null);

  // Rastreamento da sessão para o Histórico
  const sessionStartedAtRef = useRef<number | null>(null);
  const activeRunStartedAtRef = useRef<number | null>(null);
  const accumulatedActiveMsRef = useRef(0);
  const completedWorkIndicesRef = useRef<Set<number>>(new Set());
  const hasLoggedSessionRef = useRef(false);

  const settingsRef = useRef(settings);
  const routineRef = useRef(routine);
  const timelineRef = useRef(timeline);
  const totalRoutineSecRef = useRef(totalRoutineSec);
  const totalWorkStepsRef = useRef(totalWorkSteps);
  const soundCbRef = useRef(onEventSound);
  const completedCbRef = useRef(onSessionCompleted);

  settingsRef.current = settings;
  routineRef.current = routine;
  timelineRef.current = timeline;
  totalRoutineSecRef.current = totalRoutineSec;
  totalWorkStepsRef.current = totalWorkSteps;
  soundCbRef.current = onEventSound;
  completedCbRef.current = onSessionCompleted;

  const getElapsedActiveMs = useCallback((): number => {
    let total = accumulatedActiveMsRef.current;
    if (activeRunStartedAtRef.current !== null) {
      total += Math.max(0, Date.now() - activeRunStartedAtRef.current);
    }
    return total;
  }, []);

  const buildHistoryEntry = useCallback(
    (entryStatus: HistoryStatus): HistoryEntry | null => {
      const active = routineRef.current;
      if (!active) return null;

      const now = Date.now();
      const startedAt = sessionStartedAtRef.current ?? now;
      const elapsedSec =
        entryStatus === 'completed'
          ? Math.max(totalRoutineSecRef.current, Math.round(getElapsedActiveMs() / 1000))
          : Math.max(0, Math.round(getElapsedActiveMs() / 1000));

      const completedWork =
        entryStatus === 'completed'
          ? totalWorkStepsRef.current
          : completedWorkIndicesRef.current.size;

      return {
        id: `hist-${now}-${Math.floor(Math.random() * 1000)}`,
        routineId: active.id,
        routineName: active.name,
        category: active.category,
        startedAt,
        finishedAt: now,
        plannedDurationSec: totalRoutineSecRef.current,
        completedDurationSec: elapsedSec,
        completedWorkSteps: completedWork,
        totalWorkSteps: totalWorkStepsRef.current,
        status: entryStatus,
        notes: '',
      };
    },
    [getElapsedActiveMs]
  );

  const syncOngoingNotification = useCallback(
    (index: number, endAtMs: number) => {
      const active = routineRef.current;
      const steps = timelineRef.current;
      const step = steps[index];
      if (!active || !step || !settingsRef.current.showTimerNotification) return;

      showOngoingTimerNotification({
        routineName: active.name,
        stepTitle: step.title,
        phase: step.phase,
        phaseColor: settingsRef.current.phaseColors[step.phase],
        endAtMs,
        nextStepTitle: steps[index + 1]?.title,
        stepIndex: index,
        totalSteps: steps.length,
      }).catch(() => {});
    },
    []
  );

  const clearNotifications = useCallback(() => {
    cancelScheduledTimerNotifications().catch(() => {});
    dismissOngoingTimerNotification().catch(() => {});
  }, []);

  const triggerHaptic = useCallback((type: 'step' | 'tick' | 'done') => {
    if (!settingsRef.current.hapticsEnabled) return;
    try {
      if (type === 'done') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {}
        );
      } else if (type === 'step') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      } else {
        Haptics.selectionAsync().catch(() => {});
      }
    } catch {
      // Haptics podem não estar disponíveis em alguns emuladores.
    }
  }, []);

  const finishSession = useCallback(
    (playSound: boolean) => {
      const steps = timelineRef.current;
      // Conta o último step de trabalho caso estivesse em execução
      const lastIdx = stepIndexRef.current;
      if (steps[lastIdx]?.phase === 'work') {
        completedWorkIndicesRef.current.add(lastIdx);
      }

      if (activeRunStartedAtRef.current !== null) {
        accumulatedActiveMsRef.current += Math.max(
          0,
          Date.now() - activeRunStartedAtRef.current
        );
        activeRunStartedAtRef.current = null;
      }

      stepIndexRef.current = Math.max(0, steps.length - 1);
      statusRef.current = 'completed';
      stepEndAtRef.current = null;
      remainingMsRef.current = 0;
      lastCountdownBeepRef.current = null;

      setCurrentStepIndex(stepIndexRef.current);
      setRemainingMs(0);
      setStatus('completed');
      setHasProgress(false);
      clearNotifications();

      if (playSound) {
        soundCbRef.current('routineDone', routineRef.current);
        triggerHaptic('done');
      }

      if (!hasLoggedSessionRef.current) {
        hasLoggedSessionRef.current = true;
        const entry = buildHistoryEntry('completed');
        if (entry && completedCbRef.current) {
          completedCbRef.current(entry);
        }
      }
    },
    [buildHistoryEntry, clearNotifications, triggerHaptic]
  );

  const enterStep = useCallback(
    (index: number, startClock: boolean, playSound: boolean, fromTimestamp?: number) => {
      const steps = timelineRef.current;
      const step = steps[index];
      if (!step) {
        finishSession(playSound);
        return;
      }

      const durationMs = step.durationSec * 1000;
      const baseTs = fromTimestamp ?? Date.now();
      stepIndexRef.current = index;
      remainingMsRef.current = durationMs;
      lastCountdownBeepRef.current = null;
      stepEndAtRef.current = startClock ? baseTs + durationMs : null;

      setCurrentStepIndex(index);
      setRemainingMs(durationMs);

      if (startClock && stepEndAtRef.current !== null) {
        syncOngoingNotification(index, stepEndAtRef.current);
      }

      if (playSound && step.phase !== 'prep') {
        soundCbRef.current(step.soundEvent, routineRef.current);
        triggerHaptic('step');
      }
    },
    [finishSession, syncOngoingNotification, triggerHaptic]
  );

  // Reinicia o estado sempre que a rotina ativa muda ou é editada/salva.
  useEffect(() => {
    const firstMs = (timeline[0]?.durationSec ?? 0) * 1000;
    statusRef.current = 'idle';
    stepIndexRef.current = 0;
    stepEndAtRef.current = null;
    remainingMsRef.current = firstMs;
    lastCountdownBeepRef.current = null;
    sessionStartedAtRef.current = null;
    activeRunStartedAtRef.current = null;
    accumulatedActiveMsRef.current = 0;
    completedWorkIndicesRef.current = new Set();
    hasLoggedSessionRef.current = false;

    setStatus('idle');
    setCurrentStepIndex(0);
    setRemainingMs(firstMs);
    setHasProgress(false);
    clearNotifications();
  }, [routine?.id, routine?.updatedAt, timeline, clearNotifications]);

  // Limpeza ao desmontar
  useEffect(() => {
    return () => {
      clearNotifications();
    };
  }, [clearNotifications]);

  // Mantém a tela ligada durante sessões ativas (se configurado em Ajustes).
  useEffect(() => {
    const shouldStayAwake = status === 'running' && settings.keepScreenAwake;

    if (shouldStayAwake) {
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    } else {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }

    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [status, settings.keepScreenAwake]);

  const tick = useCallback(() => {
    if (statusRef.current !== 'running' || stepEndAtRef.current === null) {
      return;
    }

    const now = Date.now();
    let endAt = stepEndAtRef.current;
    let index = stepIndexRef.current;
    const steps = timelineRef.current;

    if (now >= endAt) {
      while (now >= endAt) {
        // Marca a etapa de trabalho recém-concluída para o Histórico
        if (steps[index]?.phase === 'work') {
          completedWorkIndicesRef.current.add(index);
        }

        index += 1;
        if (index >= steps.length) {
          finishSession(true);
          return;
        }
        endAt += steps[index].durationSec * 1000;
      }

      stepIndexRef.current = index;
      stepEndAtRef.current = endAt;
      lastCountdownBeepRef.current = null;
      setCurrentStepIndex(index);
      syncOngoingNotification(index, endAt);

      const newStep = steps[index];
      if (newStep && newStep.phase !== 'prep') {
        soundCbRef.current(newStep.soundEvent, routineRef.current);
        triggerHaptic('step');
      }
    }

    const nextRemaining = Math.max(0, endAt - now);
    remainingMsRef.current = nextRemaining;
    setRemainingMs(nextRemaining);

    if (getElapsedActiveMs() >= 5000) {
      setHasProgress(true);
    }

    const secCeil = Math.ceil(nextRemaining / 1000);
    if (
      settingsRef.current.countdownBeeps &&
      secCeil >= 1 &&
      secCeil <= 3 &&
      steps[index] &&
      steps[index].durationSec >= 3 &&
      lastCountdownBeepRef.current !== secCeil
    ) {
      lastCountdownBeepRef.current = secCeil;
      soundCbRef.current('countdownTick', routineRef.current);
      triggerHaptic('tick');
    }
  }, [finishSession, getElapsedActiveMs, syncOngoingNotification, triggerHaptic]);

  useEffect(() => {
    if (status !== 'running') return;
    // 50ms (~20 fps) deixa a rotação do anel e do ponteiro bem fluida sem pesar na bateria.
    const interval = setInterval(tick, 50);
    return () => clearInterval(interval);
  }, [status, tick]);

  const pause = useCallback(() => {
    if (statusRef.current !== 'running') return;
    if (stepEndAtRef.current !== null) {
      const rem = Math.max(0, stepEndAtRef.current - Date.now());
      remainingMsRef.current = rem;
      setRemainingMs(rem);
    }
    if (activeRunStartedAtRef.current !== null) {
      accumulatedActiveMsRef.current += Math.max(
        0,
        Date.now() - activeRunStartedAtRef.current
      );
      activeRunStartedAtRef.current = null;
    }
    if (getElapsedActiveMs() >= 5000) {
      setHasProgress(true);
    }
    stepEndAtRef.current = null;
    statusRef.current = 'paused';
    setStatus('paused');
    clearNotifications();
  }, [clearNotifications, getElapsedActiveMs]);

  // Reage a minimização / retorno do app no Android:
  // - Ao sair para outro app: agenda alertas nativos com som para as próximas transições!
  // - Ao voltar: cancela agendamentos pendentes e sincroniza a tela ao milissegundo.
  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        if (nextState === 'background' || nextState === 'inactive') {
          setNotificationAppForegroundState(false);

          if (statusRef.current === 'running') {
            if (!settingsRef.current.continueInBackground) {
              pause();
              return;
            }
            const active = routineRef.current;
            const endAt = stepEndAtRef.current;
            if (active && endAt !== null) {
              syncOngoingNotification(stepIndexRef.current, endAt);
              if (settingsRef.current.backgroundSoundAlerts) {
                scheduleBackgroundStepNotifications({
                  routine: active,
                  timeline: timelineRef.current,
                  currentIndex: stepIndexRef.current,
                  currentStepEndAtMs: endAt,
                  settings: settingsRef.current,
                }).catch(() => {});
              }
            }
          }
        } else if (nextState === 'active') {
          setNotificationAppForegroundState(true);
          cancelScheduledTimerNotifications().catch(() => {});
          if (statusRef.current === 'running') {
            tick();
            if (statusRef.current === 'running' && stepEndAtRef.current !== null) {
              syncOngoingNotification(stepIndexRef.current, stepEndAtRef.current);
            }
          }
        }
      }
    );
    return () => subscription.remove();
  }, [pause, syncOngoingNotification, tick]);

  const start = useCallback(() => {
    const steps = timelineRef.current;
    if (steps.length === 0) return;

    if (
      settingsRef.current.showTimerNotification ||
      settingsRef.current.backgroundSoundAlerts
    ) {
      ensureNotificationSetup().then(() => {
        if (
          statusRef.current === 'running' &&
          stepEndAtRef.current !== null &&
          settingsRef.current.showTimerNotification
        ) {
          syncOngoingNotification(stepIndexRef.current, stepEndAtRef.current);
        }
      });
    }

    if (statusRef.current === 'idle' || statusRef.current === 'completed') {
      sessionStartedAtRef.current = Date.now();
      activeRunStartedAtRef.current = Date.now();
      accumulatedActiveMsRef.current = 0;
      completedWorkIndicesRef.current = new Set();
      hasLoggedSessionRef.current = false;
      setHasProgress(false);

      const firstStep = steps[0];
      statusRef.current = 'running';
      setStatus('running');
      enterStep(0, true, firstStep.phase !== 'prep');
      if (firstStep.phase === 'prep') {
        triggerHaptic('step');
      }
      return;
    }

    if (statusRef.current === 'paused') {
      activeRunStartedAtRef.current = Date.now();
      const endAt = Date.now() + remainingMsRef.current;
      stepEndAtRef.current = endAt;
      statusRef.current = 'running';
      setStatus('running');
      syncOngoingNotification(stepIndexRef.current, endAt);
    }
  }, [enterStep, syncOngoingNotification, triggerHaptic]);

  const toggle = useCallback(() => {
    if (statusRef.current === 'running') {
      pause();
    } else {
      start();
    }
  }, [pause, start]);

  const skipNext = useCallback(() => {
    const steps = timelineRef.current;
    if (steps.length === 0) return;
    const isRunning = statusRef.current === 'running';
    enterStep(stepIndexRef.current + 1, isRunning, true);
  }, [enterStep]);

  const skipPrev = useCallback(() => {
    const steps = timelineRef.current;
    if (steps.length === 0) return;
    const isRunning = statusRef.current === 'running';
    const currentIdx = stepIndexRef.current;
    const prevIdx = Math.max(0, currentIdx - 1);
    enterStep(prevIdx, isRunning, isRunning && prevIdx !== currentIdx);
  }, [enterStep]);

  const reset = useCallback(() => {
    const steps = timelineRef.current;
    const firstMs = (steps[0]?.durationSec ?? 0) * 1000;
    statusRef.current = 'idle';
    stepIndexRef.current = 0;
    stepEndAtRef.current = null;
    remainingMsRef.current = firstMs;
    lastCountdownBeepRef.current = null;
    sessionStartedAtRef.current = null;
    activeRunStartedAtRef.current = null;
    accumulatedActiveMsRef.current = 0;
    completedWorkIndicesRef.current = new Set();
    hasLoggedSessionRef.current = false;

    setStatus('idle');
    setCurrentStepIndex(0);
    setRemainingMs(firstMs);
    setHasProgress(false);
    clearNotifications();
  }, [clearNotifications]);

  const jumpToStep = useCallback(
    (index: number) => {
      const steps = timelineRef.current;
      if (index < 0 || index >= steps.length) return;
      const isRunning = statusRef.current === 'running';
      if (statusRef.current === 'completed') {
        statusRef.current = 'paused';
        setStatus('paused');
      }
      enterStep(index, isRunning, isRunning);
    },
    [enterStep]
  );

  const currentStep = timeline[currentStepIndex];
  const nextStep = timeline[currentStepIndex + 1];

  const stepDurationMs = (currentStep?.durationSec ?? 1) * 1000;
  const stepProgress =
    status === 'completed'
      ? 1
      : Math.min(1, Math.max(0, 1 - remainingMs / stepDurationMs));

  const remainingFutureSec = useMemo(() => {
    if (status === 'completed') return 0;
    return timeline
      .slice(currentStepIndex + 1)
      .reduce((sum, s) => sum + s.durationSec, 0);
  }, [timeline, currentStepIndex, status]);

  const totalRemainingSec =
    status === 'completed'
      ? 0
      : Math.ceil(remainingMs / 1000) + remainingFutureSec;

  return {
    status,
    timeline,
    currentStepIndex,
    currentStep,
    nextStep,
    remainingMs,
    stepProgress,
    totalRoutineSec,
    totalRemainingSec,
    hasProgress,
    start,
    pause,
    toggle,
    skipNext,
    skipPrev,
    reset,
    jumpToStep,
    buildHistoryEntry,
  };
}
