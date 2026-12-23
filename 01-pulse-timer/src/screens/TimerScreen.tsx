import { Ionicons } from '@expo/vector-icons';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CircularTimerRing } from '../components/CircularTimerRing';
import { useAppContext } from '../context/AppContext';
import { formatTime } from '../engine/timelineCompiler';
import { useIntervalTimer } from '../engine/useIntervalTimer';
import { PHASE_SHORT_LABELS } from '../theme/colors';
import { getContrastTextColor, resolveAppTheme } from '../theme/themeResolver';
import {
  HistoryEntry,
  MainTabParamList,
  PhaseType,
  RootStackParamList,
} from '../types/models';

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'Cronômetro'>,
  NativeStackScreenProps<RootStackParamList>
>;

export function TimerScreen({ navigation }: Props) {
  const {
    activeRoutine,
    settings,
    playEventSound,
    addHistoryEntry,
    startEditingRoutine,
  } = useAppContext();
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const handleSessionCompleted = useCallback(
    (entry: HistoryEntry) => {
      addHistoryEntry(entry);
      setSavedBanner('Sessão registrada no Histórico!');
      setTimeout(() => setSavedBanner(null), 4000);
    },
    [addHistoryEntry]
  );

  const timer = useIntervalTimer(
    activeRoutine,
    settings,
    playEventSound,
    handleSessionCompleted
  );
  const theme = useMemo(() => resolveAppTheme(settings), [settings]);

  const handleResetPress = () => {
    if (timer.hasProgress && timer.status !== 'completed') {
      Alert.alert(
        'Encerrar sessão?',
        'Deseja salvar o que você já fez no Histórico antes de zerar?',
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Apenas zerar',
            style: 'destructive',
            onPress: () => timer.reset(),
          },
          {
            text: 'Salvar parcial',
            onPress: () => {
              const partial = timer.buildHistoryEntry('partial');
              if (partial) {
                addHistoryEntry(partial);
                setSavedBanner('Sessão parcial salva no Histórico!');
                setTimeout(() => setSavedBanner(null), 4000);
              }
              timer.reset();
            },
          },
        ]
      );
      return;
    }
    timer.reset();
  };

  const activePhase: PhaseType =
    timer.status === 'completed'
      ? 'done'
      : timer.currentStep?.phase ?? 'work';

  const phaseColor = settings.phaseColors[activePhase];
  const isFullColor = settings.themeStyle === 'full-color';

  const screenBg = isFullColor ? phaseColor : theme.background;
  const fgPrimary = isFullColor
    ? getContrastTextColor(phaseColor)
    : theme.textPrimary;
  const fgSecondary = isFullColor
    ? fgPrimary === '#FFFFFF'
      ? 'rgba(255,255,255,0.82)'
      : 'rgba(11,14,20,0.75)'
    : theme.textSecondary;
  const cardBg = isFullColor
    ? fgPrimary === '#FFFFFF'
      ? 'rgba(0,0,0,0.22)'
      : 'rgba(255,255,255,0.28)'
    : theme.surface;
  const cardBorder = isFullColor
    ? fgPrimary === '#FFFFFF'
      ? 'rgba(255,255,255,0.28)'
      : 'rgba(11,14,20,0.18)'
    : theme.border;
  const primaryButtonBg = isFullColor ? fgPrimary : phaseColor;
  const primaryButtonFg = isFullColor
    ? phaseColor
    : getContrastTextColor(phaseColor);

  const remainingSeconds =
    timer.status === 'completed' ? 0 : Math.ceil(timer.remainingMs / 1000);
  const overallProgress =
    timer.totalRoutineSec > 0
      ? Math.min(
          1,
          Math.max(0, 1 - timer.totalRemainingSec / timer.totalRoutineSec)
        )
      : 0;

  if (!activeRoutine || timer.timeline.length === 0) {
    return (
      <View style={[styles.emptyCenter, { backgroundColor: theme.background }]}>
        <Ionicons name="timer-outline" size={44} color={theme.textMuted} />
        <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
          Nenhuma rotina selecionada
        </Text>
        <Text style={[styles.emptyBody, { color: theme.textSecondary }]}>
          Escolha ou crie uma rotina na aba Rotinas.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: screenBg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {savedBanner ? (
        <View
          style={[
            styles.savedToast,
            { backgroundColor: cardBg, borderColor: cardBorder },
          ]}
        >
          <Ionicons name="checkmark-circle" size={16} color={fgPrimary} />
          <Text style={[styles.savedToastText, { color: fgPrimary }]}>
            {savedBanner}
          </Text>
        </View>
      ) : null}

      <View style={styles.topBar}>
        <Text style={[styles.routineName, { color: fgPrimary }]}>
          {activeRoutine.name}
        </Text>
        <Text style={[styles.progressText, { color: fgSecondary }]}>
          {timer.status === 'completed'
            ? 'Sessão finalizada!'
            : timer.currentStep?.subtitle ?? ''}
        </Text>
        {timer.status === 'idle' ? (
          <Pressable
            style={({ pressed }) => [
              styles.editRoutinePill,
              { backgroundColor: cardBg, borderColor: cardBorder },
              pressed && styles.pressed,
            ]}
            onPress={() => {
              startEditingRoutine(activeRoutine.id);
              navigation.navigate('Editor', { mode: 'edit' });
            }}
          >
            <Ionicons name="create-outline" size={14} color={fgPrimary} />
            <Text style={[styles.editRoutineText, { color: fgPrimary }]}>
              Editar rotina
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View
        style={[
          styles.phaseBadge,
          {
            backgroundColor: isFullColor ? cardBg : `${phaseColor}22`,
            borderColor: isFullColor ? cardBorder : phaseColor,
          },
        ]}
      >
        <View
          style={[
            styles.phaseDot,
            { backgroundColor: isFullColor ? fgPrimary : phaseColor },
          ]}
        />
        <Text
          style={[
            styles.phaseBadgeText,
            { color: isFullColor ? fgPrimary : phaseColor },
          ]}
        >
          {PHASE_SHORT_LABELS[activePhase]}
        </Text>
      </View>

      <CircularTimerRing
        size={284}
        strokeWidth={12}
        progress={timer.stepProgress}
        activeColor={isFullColor ? fgPrimary : phaseColor}
        trackColor={isFullColor ? cardBorder : theme.border}
        fillColor={cardBg}
        pointerCoreColor={isFullColor ? phaseColor : theme.surface}
      >
        <Text style={[styles.timerDigits, { color: fgPrimary }]}>
          {timer.status === 'completed' ? 'FIM!' : formatTime(remainingSeconds)}
        </Text>
        <Text
          style={[styles.stepName, { color: fgSecondary }]}
          numberOfLines={2}
        >
          {timer.status === 'completed'
            ? 'Excelente trabalho!'
            : timer.currentStep?.title ?? ''}
        </Text>

        <View
          style={[
            styles.stepProgressTrack,
            { backgroundColor: isFullColor ? cardBorder : theme.border },
          ]}
        >
          <View
            style={[
              styles.stepProgressFill,
              {
                width: `${Math.round(timer.stepProgress * 100)}%`,
                backgroundColor: isFullColor ? fgPrimary : phaseColor,
              },
            ]}
          />
        </View>
      </CircularTimerRing>

      <View
        style={[
          styles.nextPill,
          { backgroundColor: cardBg, borderColor: cardBorder },
        ]}
      >
        <Ionicons
          name={
            timer.status === 'completed'
              ? 'checkmark-circle'
              : 'arrow-forward-circle-outline'
          }
          size={18}
          color={
            isFullColor
              ? fgPrimary
              : timer.nextStep
                ? settings.phaseColors[timer.nextStep.phase]
                : settings.phaseColors.done
          }
        />
        <Text style={[styles.nextPillText, { color: fgPrimary }]} numberOfLines={1}>
          {timer.status === 'completed'
            ? 'Toque em Repetir para fazer novamente'
            : timer.nextStep
              ? `Próximo: ${timer.nextStep.title} (${formatTime(timer.nextStep.durationSec)})`
              : 'Última etapa da rotina!'}
        </Text>
      </View>

      <View style={styles.controlsRow}>
        <Pressable
          style={({ pressed }) => [
            styles.smallControl,
            { backgroundColor: cardBg, borderColor: cardBorder },
            pressed && styles.pressed,
          ]}
          onPress={handleResetPress}
          accessibilityLabel="Reiniciar"
        >
          <Ionicons name="refresh" size={21} color={fgPrimary} />
          <Text style={[styles.controlLabel, { color: fgSecondary }]}>
            Zerar
          </Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.smallControl,
            { backgroundColor: cardBg, borderColor: cardBorder },
            pressed && styles.pressed,
          ]}
          onPress={timer.skipPrev}
          accessibilityLabel="Etapa anterior"
        >
          <Ionicons name="play-skip-back" size={21} color={fgPrimary} />
          <Text style={[styles.controlLabel, { color: fgSecondary }]}>
            Voltar
          </Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.primaryControl,
            { backgroundColor: primaryButtonBg },
            pressed && styles.pressed,
          ]}
          onPress={timer.toggle}
        >
          <Ionicons
            name={timer.status === 'running' ? 'pause' : 'play'}
            size={32}
            color={primaryButtonFg}
          />
          <Text style={[styles.primaryControlLabel, { color: primaryButtonFg }]}>
            {timer.status === 'running'
              ? 'Pausar'
              : timer.status === 'paused'
                ? 'Retomar'
                : timer.status === 'completed'
                  ? 'Repetir'
                  : 'Iniciar'}
          </Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.smallControl,
            { backgroundColor: cardBg, borderColor: cardBorder },
            pressed && styles.pressed,
          ]}
          onPress={timer.skipNext}
          accessibilityLabel="Próxima etapa"
        >
          <Ionicons name="play-skip-forward" size={21} color={fgPrimary} />
          <Text style={[styles.controlLabel, { color: fgSecondary }]}>
            Pular
          </Text>
        </Pressable>
      </View>

      <View
        style={[
          styles.footerCard,
          { backgroundColor: cardBg, borderColor: cardBorder },
        ]}
      >
        <View style={styles.footerRow}>
          <Text style={[styles.footerLabel, { color: fgSecondary }]}>
            Etapa {Math.min(timer.currentStepIndex + 1, timer.timeline.length)}/
            {timer.timeline.length}
          </Text>
          <Text style={[styles.footerValue, { color: fgPrimary }]}>
            Restam {formatTime(timer.totalRemainingSec)} de{' '}
            {formatTime(timer.totalRoutineSec)}
          </Text>
        </View>
        <View
          style={[
            styles.overallTrack,
            { backgroundColor: isFullColor ? cardBorder : theme.border },
          ]}
        >
          <View
            style={[
              styles.overallFill,
              {
                width: `${Math.round(overallProgress * 100)}%`,
                backgroundColor: isFullColor ? fgPrimary : phaseColor,
              },
            ]}
          />
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.timelineBtn,
            { borderColor: cardBorder },
            pressed && styles.pressed,
          ]}
          onPress={() => setTimelineOpen(true)}
        >
          <Ionicons name="list-outline" size={16} color={fgPrimary} />
          <Text style={[styles.timelineBtnText, { color: fgPrimary }]}>
            Ver linha do tempo ({timer.timeline.length} etapas)
          </Text>
        </Pressable>
      </View>

      <Modal
        visible={timelineOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setTimelineOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                Linha do Tempo — {activeRoutine.name}
              </Text>
              <Pressable onPress={() => setTimelineOpen(false)}>
                <Ionicons name="close" size={24} color={theme.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.modalHint, { color: theme.textSecondary }]}>
              Toque em qualquer etapa para pular direto para ela.
            </Text>

            <ScrollView style={styles.modalList}>
              {timer.timeline.map((step) => {
                const isCurrent =
                  timer.status !== 'completed' &&
                  step.index === timer.currentStepIndex;
                const stepColor = settings.phaseColors[step.phase];
                return (
                  <Pressable
                    key={step.index}
                    style={[
                      styles.timelineItem,
                      {
                        borderColor: isCurrent ? stepColor : theme.border,
                        backgroundColor: isCurrent
                          ? `${stepColor}1E`
                          : theme.background,
                      },
                    ]}
                    onPress={() => {
                      timer.jumpToStep(step.index);
                      setTimelineOpen(false);
                    }}
                  >
                    <View
                      style={[
                        styles.timelineDot,
                        { backgroundColor: stepColor },
                      ]}
                    />
                    <View style={styles.timelineItemBody}>
                      <Text
                        style={[
                          styles.timelineItemTitle,
                          { color: theme.textPrimary },
                        ]}
                      >
                        {step.index + 1}. {step.title}
                      </Text>
                      <Text
                        style={[
                          styles.timelineItemSub,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {step.subtitle}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.timelineItemDur,
                        { color: isCurrent ? stepColor : theme.textSecondary },
                      ]}
                    >
                      {formatTime(step.durationSec)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 20,
    paddingBottom: 32,
    alignItems: 'center',
    gap: 18,
  },
  savedToast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  savedToastText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  emptyTitle: { fontSize: 18, fontWeight: '800' },
  emptyBody: { fontSize: 14, textAlign: 'center' },
  topBar: {
    alignItems: 'center',
    gap: 4,
  },
  routineName: { fontSize: 22, fontWeight: '800' },
  progressText: { fontSize: 14, fontWeight: '600' },
  editRoutinePill: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  editRoutineText: {
    fontSize: 12,
    fontWeight: '700',
  },
  phaseBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  phaseDot: { width: 8, height: 8, borderRadius: 4 },
  phaseBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  timerDigits: {
    fontSize: 64,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  stepName: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  stepProgressTrack: {
    width: '78%',
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 4,
  },
  stepProgressFill: {
    height: '100%',
    borderRadius: 3,
  },
  nextPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    maxWidth: '100%',
  },
  nextPillText: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  controlsRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  smallControl: {
    width: 66,
    height: 70,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  controlLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  primaryControl: {
    width: 108,
    height: 86,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  primaryControlLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  footerCard: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerLabel: { fontSize: 12, fontWeight: '700' },
  footerValue: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  overallTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  overallFill: {
    height: '100%',
    borderRadius: 3,
  },
  timelineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  timelineBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '78%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', flex: 1 },
  modalHint: { fontSize: 12 },
  modalList: { marginTop: 4 },
  timelineItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  timelineDot: { width: 10, height: 10, borderRadius: 5 },
  timelineItemBody: { flex: 1, gap: 2 },
  timelineItemTitle: { fontSize: 14, fontWeight: '700' },
  timelineItemSub: { fontSize: 12 },
  timelineItemDur: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  pressed: { opacity: 0.82 },
});
