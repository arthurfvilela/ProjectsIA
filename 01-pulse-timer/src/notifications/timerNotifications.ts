import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  dismissNativeCountdownNotification,
  isNativeCountdownAvailable,
  showNativeCountdownNotification,
} from '../../modules/live-timer-notification';
import {
  BUILTIN_SOUNDS,
  getBuiltinWavFilename,
  resolveSoundIdForEvent,
} from '../audio/soundEngine';
import { formatTime } from '../engine/timelineCompiler';
import { PHASE_SHORT_LABELS } from '../theme/colors';
import {
  AppSettings,
  Routine,
  SoundEventKey,
  TimelineStep,
} from '../types/models';

const ONGOING_NOTIFICATION_ID = 'pulse-timer-ongoing';
const ONGOING_CHANNEL_ID = 'pulse-timer-ongoing-v1';
const DEFAULT_ALERT_CHANNEL_ID = 'pulse-alert-default-v1';
const MAX_SCHEDULED_TRANSITIONS = 24;

let isAppInForeground = true;
let setupDone = false;
const scheduledNotificationIds = new Set<string>();

function getAlertChannelIdForSound(soundId: string): string {
  const wav = getBuiltinWavFilename(soundId);
  if (!wav) return DEFAULT_ALERT_CHANNEL_ID;
  const stem = wav.replace('.wav', '');
  return `pulse-alert-${stem}-v1`;
}

// Configura como o app reage a notificações recebidas enquanto está aberto:
// quando o usuário está olhando para a tela do cronômetro, o `expo-audio` já toca o som;
// quando está em outro app (segundo plano), o Android entrega banner + som nativo do canal!
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: !isAppInForeground,
    shouldShowList: true,
    shouldPlaySound: !isAppInForeground,
    shouldSetBadge: false,
  }),
});

export function setNotificationAppForegroundState(inForeground: boolean): void {
  isAppInForeground = inForeground;
}

function formatClock(timestampMs: number): string {
  const d = new Date(timestampMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Solicita permissão de notificações e cria os canais Android (um silencioso para
 * o status fixo na barra de notificações e um canal por som embutido `.wav`).
 */
export async function ensureNotificationSetup(): Promise<boolean> {
  try {
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.granted;
    if (!granted && existing.canAskAgain) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }

    if (Platform.OS === 'android' && !setupDone) {
      // Canal silencioso para a barra fixa do timer (não vibra nem apita a cada atualização)
      await Notifications.setNotificationChannelAsync(ONGOING_CHANNEL_ID, {
        name: 'Cronômetro ativo',
        importance: Notifications.AndroidImportance.LOW,
        sound: null,
        vibrationPattern: [0],
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });

      // Canal fallback para sons customizados importados em runtime
      await Notifications.setNotificationChannelAsync(DEFAULT_ALERT_CHANNEL_ID, {
        name: 'Alertas do BalanceTimer (Padrão)',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: [0, 220, 120, 220],
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });

      // Um canal dedicado por som embutido `.wav` (Android 8+ amarra o som ao canal)
      for (const sound of BUILTIN_SOUNDS) {
        const wav = getBuiltinWavFilename(sound.id);
        if (!wav) continue;
        await Notifications.setNotificationChannelAsync(
          getAlertChannelIdForSound(sound.id),
          {
            name: `BalanceTimer — ${sound.label}`,
            importance: Notifications.AndroidImportance.MAX,
            sound: wav,
            vibrationPattern: [0, 250, 120, 250],
            lockscreenVisibility:
              Notifications.AndroidNotificationVisibility.PUBLIC,
          }
        );
      }

      setupDone = true;
    }

    return granted;
  } catch (error) {
    console.warn('Falha ao configurar notificações:', error);
    return false;
  }
}

export interface OngoingTimerNotificationParams {
  routineName: string;
  stepTitle: string;
  phase: TimelineStep['phase'];
  phaseColor?: string;
  endAtMs: number;
  nextStepTitle?: string;
  stepIndex: number;
  totalSteps: number;
}

/**
 * Mostra (ou atualiza) uma única notificação fixa na aba de notificações do Android.
 *
 * No APK instalado (com o módulo nativo Kotlin), usa o Chronometer CountDown oficial
 * do Android (`00:42 -> 00:41 -> 00:40...`) decaindo ao vivo sem gastar bateria.
 * No Expo Go / iOS, cai automaticamente no fallback com horário exato de término.
 */
export async function showOngoingTimerNotification(
  params: OngoingTimerNotificationParams
): Promise<void> {
  const phaseLabel = PHASE_SHORT_LABELS[params.phase];

  if (Platform.OS === 'android' && isNativeCountdownAvailable()) {
    const title = `${phaseLabel} • ${params.stepTitle}`;
    const body = params.nextStepTitle
      ? `Etapa ${params.stepIndex + 1}/${params.totalSteps} • Próximo: ${params.nextStepTitle}`
      : `Última etapa (${params.stepIndex + 1}/${params.totalSteps})`;

    const shown = await showNativeCountdownNotification(
      title,
      body,
      params.routineName,
      params.endAtMs,
      params.phaseColor ?? '#22C55E'
    );
    if (shown) {
      return;
    }
  }

  try {
    const endsAtClock = formatClock(params.endAtMs);
    const nextText = params.nextStepTitle
      ? ` • Próximo: ${params.nextStepTitle}`
      : ' • Última etapa';

    await Notifications.scheduleNotificationAsync({
      identifier: ONGOING_NOTIFICATION_ID,
      content: {
        title: `${params.routineName} • ${phaseLabel}`,
        body: `${params.stepTitle} (${params.stepIndex + 1}/${params.totalSteps}) — termina às ${endsAtClock}${nextText}`,
        sticky: true,
        autoDismiss: false,
        sound: false,
        priority: Notifications.AndroidNotificationPriority.LOW,
        data: { kind: 'ongoing-timer' },
      },
      trigger:
        Platform.OS === 'android' ? { channelId: ONGOING_CHANNEL_ID } : null,
    });
  } catch (error) {
    console.warn('Não foi possível atualizar notificação fixa:', error);
  }
}

export async function dismissOngoingTimerNotification(): Promise<void> {
  await dismissNativeCountdownNotification();
  try {
    await Notifications.dismissNotificationAsync(ONGOING_NOTIFICATION_ID);
  } catch {
    // Ignora caso não exista notificação ativa.
  }
}

export async function cancelScheduledTimerNotifications(): Promise<void> {
  const ids = Array.from(scheduledNotificationIds);
  scheduledNotificationIds.clear();

  await Promise.all(
    ids.map(async (id) => {
      try {
        await Notifications.cancelScheduledNotificationAsync(id);
      } catch {
        // Ignora ID já entregue/expirado.
      }
    })
  );
}

export interface ScheduleBackgroundParams {
  routine: Routine;
  timeline: TimelineStep[];
  currentIndex: number;
  currentStepEndAtMs: number;
  settings: AppSettings;
}

/**
 * Agenda alertas nativos no Android para cada mudança futura de fase enquanto o app
 * estiver em segundo plano — garantindo que o som e o aviso apareçam mesmo dentro de
 * outro aplicativo (como WhatsApp ou Instagram).
 */
export async function scheduleBackgroundStepNotifications(
  params: ScheduleBackgroundParams
): Promise<void> {
  await cancelScheduledTimerNotifications();

  const { routine, timeline, currentIndex, currentStepEndAtMs, settings } =
    params;

  const now = Date.now();
  let triggerAtMs = currentStepEndAtMs;
  let scheduledCount = 0;

  try {
    for (
      let idx = currentIndex + 1;
      idx < timeline.length && scheduledCount < MAX_SCHEDULED_TRANSITIONS;
      idx++
    ) {
      const step = timeline[idx];
      const nextStepEndMs = triggerAtMs + step.durationSec * 1000;

      if (triggerAtMs > now + 500) {
        const soundId = resolveSoundIdForEvent(
          step.soundEvent as SoundEventKey,
          settings,
          routine
        );
        const channelId = getAlertChannelIdForSound(soundId);
        const wavName = getBuiltinWavFilename(soundId);

        const id = await Notifications.scheduleNotificationAsync({
          content: {
            title: `${routine.name} • ${PHASE_SHORT_LABELS[step.phase]}`,
            body: `${step.title} (${formatTime(step.durationSec)}) • termina às ${formatClock(nextStepEndMs)}`,
            sound: Platform.OS === 'ios' ? wavName ?? 'default' : wavName ?? 'default',
            priority: Notifications.AndroidNotificationPriority.MAX,
            data: { kind: 'step-transition', stepIndex: idx },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(triggerAtMs),
            channelId: Platform.OS === 'android' ? channelId : undefined,
            delivery: Platform.OS === 'android' ? 'bestEffort' : undefined,
          },
        });
        scheduledNotificationIds.add(id);
        scheduledCount += 1;
      }

      triggerAtMs = nextStepEndMs;
    }

    // Notificação final de conclusão da rotina (se estiver dentro do limite de agendamento)
    if (
      triggerAtMs > now + 500 &&
      scheduledCount < MAX_SCHEDULED_TRANSITIONS + 1
    ) {
      const doneSoundId = resolveSoundIdForEvent(
        'routineDone',
        settings,
        routine
      );
      const doneChannelId = getAlertChannelIdForSound(doneSoundId);
      const doneWav = getBuiltinWavFilename(doneSoundId);

      const doneId = await Notifications.scheduleNotificationAsync({
        content: {
          title: `${routine.name} • CONCLUÍDO!`,
          body: 'Sessão finalizada e registrada no seu Histórico.',
          sound: doneWav ?? 'default',
          priority: Notifications.AndroidNotificationPriority.MAX,
          data: { kind: 'routine-done' },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(triggerAtMs),
          channelId: Platform.OS === 'android' ? doneChannelId : undefined,
          delivery: Platform.OS === 'android' ? 'bestEffort' : undefined,
        },
      });
      scheduledNotificationIds.add(doneId);
    }
  } catch (error) {
    console.warn('Não foi possível agendar alertas de segundo plano:', error);
  }
}
