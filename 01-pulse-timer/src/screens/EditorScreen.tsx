import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  SOUND_EVENT_LABELS,
  SOUND_EVENT_ORDER,
  getSoundLabel,
} from '../audio/soundEngine';
import { DurationInput, NumericInput } from '../components/DurationInput';
import { useAppContext } from '../context/AppContext';
import {
  compileRoutineToTimeline,
  formatTime,
  getTimelineTotalSeconds,
} from '../engine/timelineCompiler';
import { resolveAppTheme } from '../theme/themeResolver';
import {
  RootStackParamList,
  Routine,
  RoutineBlock,
  RoutineCategory,
  SoundEventKey,
} from '../types/models';

type Props = NativeStackScreenProps<RootStackParamList, 'Editor'>;

const CATEGORIES: RoutineCategory[] = ['Treino', 'Luta', 'Foco', 'Outro'];
const PREP_PRESETS = [0, 5, 10, 15];

export function EditorScreen({ navigation }: Props) {
  const {
    editingRoutine,
    settings,
    allSounds,
    customSounds,
    saveRoutine,
    selectRoutineForTimer,
    previewSound,
    startNewRoutine,
  } = useAppContext();

  const theme = useMemo(() => resolveAppTheme(settings), [settings]);
  const [draft, setDraft] = useState<Routine>(editingRoutine);
  const [quickDurByBlock, setQuickDurByBlock] = useState<Record<string, number>>({});
  const [soundModalEvent, setSoundModalEvent] = useState<SoundEventKey | null>(
    null
  );

  // Sincroniza o formulário sempre que o usuário escolhe outra rotina para editar ou cria uma nova.
  useEffect(() => {
    setDraft(JSON.parse(JSON.stringify(editingRoutine)) as Routine);
    const initialQuick: Record<string, number> = {};
    editingRoutine.blocks.forEach((b) => {
      initialQuick[b.id] = b.exercises[0]?.durationSec ?? 40;
    });
    setQuickDurByBlock(initialQuick);
  }, [editingRoutine]);

  const compiledSteps = useMemo(() => compileRoutineToTimeline(draft), [draft]);
  const totalSec = useMemo(
    () => getTimelineTotalSeconds(compiledSteps),
    [compiledSteps]
  );

  const updateBlock = (
    blockId: string,
    updater: (block: RoutineBlock) => RoutineBlock
  ) => {
    setDraft((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) => (b.id === blockId ? updater(b) : b)),
    }));
  };

  const addBlock = () => {
    const stamp = Date.now();
    const newBlock: RoutineBlock = {
      id: `block-${stamp}`,
      name: `Bloco ${draft.blocks.length + 1}`,
      seriesCount: 2,
      restBetweenExercisesSec: 15,
      restBetweenSeriesSec: 45,
      exercises: [
        { id: `ex-${stamp}-1`, name: 'Exercício 1', durationSec: 30 },
      ],
    };
    setQuickDurByBlock((prev) => ({ ...prev, [newBlock.id]: 30 }));
    setDraft((prev) => ({ ...prev, blocks: [...prev.blocks, newBlock] }));
  };

  const removeBlock = (blockId: string) => {
    if (draft.blocks.length <= 1) {
      Alert.alert('Atenção', 'Uma rotina precisa ter pelo menos um bloco.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      blocks: prev.blocks.filter((b) => b.id !== blockId),
    }));
  };

  const addExercise = (blockId: string) => {
    const defaultDur = quickDurByBlock[blockId] ?? 40;
    updateBlock(blockId, (block) => ({
      ...block,
      exercises: [
        ...block.exercises,
        {
          id: `ex-${Date.now()}-${block.exercises.length + 1}`,
          name: `Exercício ${block.exercises.length + 1}`,
          durationSec: defaultDur,
        },
      ],
    }));
  };

  const removeExercise = (blockId: string, exerciseId: string) => {
    updateBlock(blockId, (block) => {
      if (block.exercises.length <= 1) {
        Alert.alert('Atenção', 'Cada bloco precisa ter pelo menos um exercício.');
        return block;
      }
      return {
        ...block,
        exercises: block.exercises.filter((ex) => ex.id !== exerciseId),
      };
    });
  };

  const applyQuickDurationToAll = (blockId: string) => {
    const targetDur = Math.max(1, quickDurByBlock[blockId] ?? 40);
    updateBlock(blockId, (block) => ({
      ...block,
      exercises: block.exercises.map((ex) => ({
        ...ex,
        durationSec: targetDur,
      })),
    }));
  };

  const setRoutineSound = (event: SoundEventKey, soundId: string | null) => {
    setDraft((prev) => {
      const nextSounds = { ...(prev.sounds ?? {}) };
      if (!soundId) {
        delete nextSounds[event];
      } else {
        nextSounds[event] = soundId;
      }
      return {
        ...prev,
        sounds: Object.keys(nextSounds).length > 0 ? nextSounds : undefined,
      };
    });
  };

  const validateAndSave = (openTimerAfter: boolean) => {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      Alert.alert('Nome obrigatório', 'Dê um nome para sua rotina antes de salvar.');
      return;
    }
    const cleanDraft: Routine = {
      ...draft,
      name: cleanName,
      updatedAt: Date.now(),
    };
    saveRoutine(cleanDraft);

    if (openTimerAfter) {
      selectRoutineForTimer(cleanDraft.id);
      navigation.navigate('MainTabs', { screen: 'Cronômetro' });
    } else {
      navigation.goBack();
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {/* Banner com cálculo ao vivo do compilador */}
      <View
        style={[
          styles.summaryBanner,
          { backgroundColor: theme.surface, borderColor: theme.primary },
        ]}
      >
        <View style={styles.summaryLeft}>
          <Text style={[styles.summaryLabel, { color: theme.textMuted }]}>
            PRÉVIA COMPILADA
          </Text>
          <Text style={[styles.summaryValue, { color: theme.textPrimary }]}>
            Total: {formatTime(totalSec)} • {compiledSteps.length} etapas
          </Text>
        </View>
        <Pressable
          style={[
            styles.newDraftBtn,
            { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
          ]}
          onPress={startNewRoutine}
        >
          <Ionicons name="add" size={16} color={theme.textPrimary} />
          <Text style={[styles.newDraftText, { color: theme.textPrimary }]}>
            Limpar
          </Text>
        </Pressable>
      </View>

      {/* Identificação da Rotina */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Identificação
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.fieldBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Nome da rotina
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: theme.textPrimary,
                  backgroundColor: theme.background,
                  borderColor: theme.border,
                },
              ]}
              value={draft.name}
              onChangeText={(text) => setDraft((prev) => ({ ...prev, name: text }))}
              placeholder="Ex: HIIT Manhã, Boxe, Pomodoro..."
              placeholderTextColor={theme.textMuted}
            />
          </View>

          <View style={styles.fieldBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Categoria
            </Text>
            <View style={styles.chipsRow}>
              {CATEGORIES.map((category) => {
                const active = draft.category === category;
                return (
                  <Pressable
                    key={category}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active
                          ? `${theme.primary}22`
                          : theme.background,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                    onPress={() => setDraft((prev) => ({ ...prev, category }))}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? theme.primary : theme.textSecondary },
                      ]}
                    >
                      {category}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.fieldBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Preparação antes de começar
            </Text>
            <View style={styles.presetRow}>
              {PREP_PRESETS.map((val) => (
                <Pressable
                  key={val}
                  style={[
                    styles.miniPreset,
                    {
                      backgroundColor:
                        draft.prepSec === val
                          ? `${settings.phaseColors.prep}33`
                          : theme.background,
                      borderColor:
                        draft.prepSec === val
                          ? settings.phaseColors.prep
                          : theme.border,
                    },
                  ]}
                  onPress={() => setDraft((prev) => ({ ...prev, prepSec: val }))}
                >
                  <Text
                    style={[
                      styles.miniPresetText,
                      { color: theme.textPrimary },
                    ]}
                  >
                    {val}s
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.prepCustomRow}>
              <Text style={[styles.helperText, { color: theme.textMuted }]}>
                Ou defina:
              </Text>
              <DurationInput
                totalSeconds={draft.prepSec}
                minSeconds={0}
                maxSeconds={3600}
                onChangeSeconds={(sec) =>
                  setDraft((prev) => ({ ...prev, prepSec: sec }))
                }
                theme={theme}
                compact
              />
            </View>
          </View>
        </View>
      </View>

      {/* Blocos da rotina */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Blocos ({draft.blocks.length})
          </Text>
          <Pressable
            style={[
              styles.addInlineBtn,
              { backgroundColor: `${theme.primary}22`, borderColor: theme.primary },
            ]}
            onPress={addBlock}
          >
            <Ionicons name="add" size={16} color={theme.primary} />
            <Text style={[styles.addInlineText, { color: theme.primary }]}>
              Adicionar bloco
            </Text>
          </Pressable>
        </View>

        {draft.blocks.map((block, blockIdx) => {
          const quickDur = quickDurByBlock[block.id] ?? 40;
          return (
            <View
              key={block.id}
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View style={styles.blockHeaderRow}>
                <TextInput
                  style={[
                    styles.blockNameInput,
                    {
                      color: theme.textPrimary,
                      backgroundColor: theme.background,
                      borderColor: theme.border,
                    },
                  ]}
                  value={block.name}
                  onChangeText={(text) =>
                    updateBlock(block.id, (b) => ({ ...b, name: text }))
                  }
                  placeholder={`Bloco ${blockIdx + 1}`}
                  placeholderTextColor={theme.textMuted}
                />
                {draft.blocks.length > 1 ? (
                  <Pressable
                    style={[
                      styles.trashBtn,
                      { backgroundColor: theme.surfaceElevated },
                    ]}
                    onPress={() => removeBlock(block.id)}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={18}
                      color={theme.danger}
                    />
                  </Pressable>
                ) : null}
              </View>

              {/* Séries / Rounds */}
              <View style={styles.settingRow}>
                <View style={styles.settingLabelWrap}>
                  <View
                    style={[styles.dot, { backgroundColor: theme.textPrimary }]}
                  />
                  <Text style={[styles.settingLabel, { color: theme.textPrimary }]}>
                    Séries / Rounds
                  </Text>
                </View>
                <View style={styles.stepperControls}>
                  <Pressable
                    style={[
                      styles.stepBtn,
                      { backgroundColor: theme.surfaceElevated },
                    ]}
                    onPress={() =>
                      updateBlock(block.id, (b) => ({
                        ...b,
                        seriesCount: Math.max(1, b.seriesCount - 1),
                      }))
                    }
                  >
                    <Text style={[styles.stepBtnText, { color: theme.textPrimary }]}>
                      -1
                    </Text>
                  </Pressable>
                  <NumericInput
                    value={block.seriesCount}
                    min={1}
                    max={99}
                    suffix="×"
                    theme={theme}
                    width={46}
                    onChangeValue={(next) =>
                      updateBlock(block.id, (b) => ({ ...b, seriesCount: next }))
                    }
                  />
                  <Pressable
                    style={[
                      styles.stepBtn,
                      { backgroundColor: theme.surfaceElevated },
                    ]}
                    onPress={() =>
                      updateBlock(block.id, (b) => ({
                        ...b,
                        seriesCount: Math.min(99, b.seriesCount + 1),
                      }))
                    }
                  >
                    <Text style={[styles.stepBtnText, { color: theme.textPrimary }]}>
                      +1
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* Descanso entre exercícios */}
              <DurationRow
                label="Descanso entre exercícios"
                dotColor={settings.phaseColors.exerciseRest}
                seconds={block.restBetweenExercisesSec}
                step={5}
                theme={theme}
                onChangeSeconds={(next) =>
                  updateBlock(block.id, (b) => ({
                    ...b,
                    restBetweenExercisesSec: next,
                  }))
                }
              />

              {/* Descanso entre séries */}
              <DurationRow
                label="Descanso entre séries"
                dotColor={settings.phaseColors.seriesRest}
                seconds={block.restBetweenSeriesSec}
                step={15}
                theme={theme}
                onChangeSeconds={(next) =>
                  updateBlock(block.id, (b) => ({
                    ...b,
                    restBetweenSeriesSec: next,
                  }))
                }
              />

              {/* Modo rápido: definir o mesmo tempo para todos os exercícios do bloco */}
              <View
                style={[
                  styles.quickApplyBox,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                  },
                ]}
              >
                <View style={styles.quickApplyRow}>
                  <Text
                    style={[
                      styles.quickApplyLabel,
                      { color: theme.textSecondary },
                    ]}
                  >
                    Tempo padrão:
                  </Text>
                  <DurationInput
                    totalSeconds={quickDur}
                    minSeconds={1}
                    maxSeconds={7200}
                    theme={theme}
                    compact
                    onChangeSeconds={(next) =>
                      setQuickDurByBlock((p) => ({ ...p, [block.id]: next }))
                    }
                  />
                </View>
                <Pressable
                  style={[
                    styles.applyAllBtn,
                    { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                  ]}
                  onPress={() => applyQuickDurationToAll(block.id)}
                >
                  <Text style={[styles.applyAllText, { color: theme.primary }]}>
                    Aplicar {formatTime(quickDur)} a todos os exercícios deste bloco
                  </Text>
                </Pressable>
              </View>

              {/* Lista individual de exercícios */}
              <View style={styles.exercisesHeader}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Exercícios / Ciclos ({block.exercises.length})
                </Text>
              </View>

              {block.exercises.map((exercise, exIdx) => (
                <View
                  key={exercise.id}
                  style={[
                    styles.exerciseCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.border,
                    },
                  ]}
                >
                  <View style={styles.exerciseTopRow}>
                    <Text
                      style={[styles.exerciseIdx, { color: theme.textMuted }]}
                    >
                      {exIdx + 1}.
                    </Text>
                    <TextInput
                      style={[
                        styles.exerciseNameInput,
                        { color: theme.textPrimary },
                      ]}
                      value={exercise.name}
                      onChangeText={(text) =>
                        updateBlock(block.id, (b) => ({
                          ...b,
                          exercises: b.exercises.map((item) =>
                            item.id === exercise.id
                              ? { ...item, name: text }
                              : item
                          ),
                        }))
                      }
                      placeholder={`Exercício ${exIdx + 1}`}
                      placeholderTextColor={theme.textMuted}
                    />
                    <Pressable
                      onPress={() => removeExercise(block.id, exercise.id)}
                      style={styles.exRemoveBtn}
                    >
                      <Ionicons
                        name="close-circle-outline"
                        size={20}
                        color={theme.textMuted}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.exerciseDurRow}>
                    <Text
                      style={[styles.durLabel, { color: theme.textSecondary }]}
                    >
                      Duração:
                    </Text>
                    <DurationInput
                      totalSeconds={exercise.durationSec}
                      minSeconds={1}
                      maxSeconds={7200}
                      theme={theme}
                      compact
                      onChangeSeconds={(nextSec) =>
                        updateBlock(block.id, (b) => ({
                          ...b,
                          exercises: b.exercises.map((item) =>
                            item.id === exercise.id
                              ? { ...item, durationSec: nextSec }
                              : item
                          ),
                        }))
                      }
                    />
                  </View>
                </View>
              ))}

              <Pressable
                style={[
                  styles.addExBtn,
                  { borderColor: theme.border, backgroundColor: theme.background },
                ]}
                onPress={() => addExercise(block.id)}
              >
                <Ionicons name="add-circle-outline" size={18} color={theme.primary} />
                <Text style={[styles.addExText, { color: theme.primary }]}>
                  Adicionar exercício
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>

      {/* Sons personalizados desta rotina */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Sons desta rotina (opcional)
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          {SOUND_EVENT_ORDER.map((eventKey, idx) => {
            const overrideId = draft.sounds?.[eventKey];
            const activeSoundId =
              overrideId ?? settings.defaultSounds[eventKey];
            return (
              <Pressable
                key={eventKey}
                style={[
                  styles.soundRow,
                  idx < SOUND_EVENT_ORDER.length - 1 && {
                    borderBottomWidth: 1,
                    borderBottomColor: theme.border,
                  },
                ]}
                onPress={() => setSoundModalEvent(eventKey)}
              >
                <View style={styles.soundRowInfo}>
                  <Text
                    style={[
                      styles.soundEventName,
                      { color: theme.textPrimary },
                    ]}
                  >
                    {SOUND_EVENT_LABELS[eventKey]}
                  </Text>
                  <Text
                    style={[
                      styles.soundChoiceLabel,
                      {
                        color: overrideId
                          ? settings.phaseColors.exerciseRest
                          : theme.textSecondary,
                      },
                    ]}
                  >
                    {overrideId
                      ? `Próprio: ${getSoundLabel(activeSoundId, customSounds)}`
                      : `Padrão global (${getSoundLabel(activeSoundId, customSounds)})`}
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={theme.textMuted}
                />
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Botões de ação */}
      <View style={styles.saveActions}>
        <Pressable
          style={({ pressed }) => [
            styles.saveSecondaryBtn,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
            },
            pressed && styles.pressed,
          ]}
          onPress={() => validateAndSave(false)}
        >
          <Ionicons name="save-outline" size={18} color={theme.textPrimary} />
          <Text style={[styles.saveSecondaryText, { color: theme.textPrimary }]}>
            Salvar Rotina
          </Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.savePrimaryBtn,
            { backgroundColor: theme.primary },
            pressed && styles.pressed,
          ]}
          onPress={() => validateAndSave(true)}
        >
          <Ionicons name="play" size={18} color="#0B0E14" />
          <Text style={styles.savePrimaryText}>Salvar e Iniciar</Text>
        </Pressable>
      </View>

      {/* Modal seletor de som com pré-escuta */}
      <Modal
        visible={soundModalEvent !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setSoundModalEvent(null)}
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
                {soundModalEvent ? SOUND_EVENT_LABELS[soundModalEvent] : ''}
              </Text>
              <Pressable onPress={() => setSoundModalEvent(null)}>
                <Ionicons name="close" size={24} color={theme.textSecondary} />
              </Pressable>
            </View>

            <ScrollView style={styles.modalList}>
              {soundModalEvent ? (
                <Pressable
                  style={[
                    styles.soundOption,
                    {
                      borderColor: !draft.sounds?.[soundModalEvent]
                        ? theme.primary
                        : theme.border,
                      backgroundColor: theme.background,
                    },
                  ]}
                  onPress={() => {
                    setRoutineSound(soundModalEvent, null);
                    setSoundModalEvent(null);
                  }}
                >
                  <View style={styles.soundOptionBody}>
                    <Text
                      style={[
                        styles.soundOptionTitle,
                        { color: theme.textPrimary },
                      ]}
                    >
                      Usar padrão global
                    </Text>
                    <Text
                      style={[
                        styles.soundOptionSub,
                        { color: theme.textSecondary },
                      ]}
                    >
                      {getSoundLabel(
                        settings.defaultSounds[soundModalEvent],
                        customSounds
                      )}
                    </Text>
                  </View>
                </Pressable>
              ) : null}

              {allSounds.map((sound) => {
                const isActive =
                  soundModalEvent && draft.sounds?.[soundModalEvent] === sound.id;
                return (
                  <View
                    key={sound.id}
                    style={[
                      styles.soundOption,
                      {
                        borderColor: isActive ? theme.primary : theme.border,
                        backgroundColor: theme.background,
                      },
                    ]}
                  >
                    <Pressable
                      style={styles.soundOptionBody}
                      onPress={() => {
                        if (soundModalEvent) {
                          setRoutineSound(soundModalEvent, sound.id);
                        }
                        setSoundModalEvent(null);
                      }}
                    >
                      <Text
                        style={[
                          styles.soundOptionTitle,
                          { color: theme.textPrimary },
                        ]}
                      >
                        {sound.label}
                      </Text>
                      <Text
                        style={[
                          styles.soundOptionSub,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {sound.description}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.previewPlayBtn,
                        { backgroundColor: theme.surfaceElevated },
                      ]}
                      onPress={() => previewSound(sound.id)}
                    >
                      <Ionicons name="play" size={16} color={theme.primary} />
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

interface DurationRowProps {
  label: string;
  dotColor: string;
  seconds: number;
  step: number;
  theme: ReturnType<typeof resolveAppTheme>;
  onChangeSeconds: (next: number) => void;
}

function DurationRow({
  label,
  dotColor,
  seconds,
  step,
  theme,
  onChangeSeconds,
}: DurationRowProps) {
  return (
    <View style={styles.durationSettingBlock}>
      <View style={styles.settingLabelWrap}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text style={[styles.settingLabel, { color: theme.textPrimary }]}>
          {label}
        </Text>
      </View>
      <View style={styles.durationSettingControls}>
        <Pressable
          style={[styles.stepBtn, { backgroundColor: theme.surfaceElevated }]}
          onPress={() => onChangeSeconds(Math.max(0, seconds - step))}
        >
          <Text style={[styles.stepBtnText, { color: theme.textPrimary }]}>
            -{step}s
          </Text>
        </Pressable>
        <DurationInput
          totalSeconds={seconds}
          minSeconds={0}
          maxSeconds={3600}
          theme={theme}
          compact
          onChangeSeconds={onChangeSeconds}
        />
        <Pressable
          style={[styles.stepBtn, { backgroundColor: theme.surfaceElevated }]}
          onPress={() => onChangeSeconds(Math.min(3600, seconds + step))}
        >
          <Text style={[styles.stepBtnText, { color: theme.textPrimary }]}>
            +{step}s
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 18,
  },
  summaryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  summaryLeft: { flex: 1, gap: 2 },
  summaryLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  summaryValue: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  newDraftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  newDraftText: { fontSize: 12, fontWeight: '700' },
  section: { gap: 10 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  addInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  addInlineText: { fontSize: 12, fontWeight: '700' },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  fieldBlock: { gap: 8 },
  label: { fontSize: 12, fontWeight: '700' },
  helperText: { fontSize: 12, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '600',
  },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: '700' },
  presetRow: { flexDirection: 'row', gap: 8 },
  miniPreset: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  miniPresetText: { fontSize: 13, fontWeight: '700' },
  prepCustomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  blockHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  blockNameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    fontWeight: '800',
  },
  trashBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  durationSettingBlock: {
    gap: 6,
  },
  durationSettingControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  settingLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  dot: { width: 9, height: 9, borderRadius: 5 },
  settingLabel: { fontSize: 13, fontWeight: '600' },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    minWidth: 40,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  stepBtnText: { fontSize: 12, fontWeight: '800' },
  quickApplyBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  quickApplyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickApplyLabel: { fontSize: 12, fontWeight: '700' },
  applyAllBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  applyAllText: { fontSize: 12, fontWeight: '700' },
  exercisesHeader: { marginTop: 2 },
  exerciseCard: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  exerciseTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  exerciseIdx: {
    width: 18,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'right',
  },
  exerciseNameInput: {
    flex: 1,
    paddingVertical: 4,
    fontSize: 14,
    fontWeight: '700',
  },
  exRemoveBtn: { padding: 2 },
  exerciseDurRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 24,
  },
  durLabel: { fontSize: 12, fontWeight: '600' },
  addExBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
    marginTop: 2,
  },
  addExText: { fontSize: 13, fontWeight: '700' },
  soundRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    gap: 10,
  },
  soundRowInfo: { flex: 1, gap: 2 },
  soundEventName: { fontSize: 13, fontWeight: '700' },
  soundChoiceLabel: { fontSize: 12, fontWeight: '500' },
  saveActions: { flexDirection: 'row', gap: 10 },
  saveSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  saveSecondaryText: { fontSize: 14, fontWeight: '800' },
  savePrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: 14,
  },
  savePrimaryText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0B0E14',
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
  modalTitle: { fontSize: 16, fontWeight: '800', flex: 1 },
  modalList: { marginTop: 4 },
  soundOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  soundOptionBody: { flex: 1, gap: 2 },
  soundOptionTitle: { fontSize: 14, fontWeight: '700' },
  soundOptionSub: { fontSize: 12 },
  previewPlayBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.82 },
});
