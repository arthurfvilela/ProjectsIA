import { Ionicons } from '@expo/vector-icons';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAppContext } from '../context/AppContext';
import {
  buildRoutineSummary,
  compileRoutineToTimeline,
  formatTime,
  getTimelineTotalSeconds,
} from '../engine/timelineCompiler';
import { resolveAppTheme } from '../theme/themeResolver';
import {
  MainTabParamList,
  RootStackParamList,
  Routine,
  RoutineCategory,
} from '../types/models';

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'Rotinas'>,
  NativeStackScreenProps<RootStackParamList>
>;

type FilterOption = 'Todas' | RoutineCategory;

const FILTERS: FilterOption[] = ['Todas', 'Treino', 'Luta', 'Foco', 'Outro'];

export function RoutinesScreen({ navigation }: Props) {
  const {
    routines,
    settings,
    activeRoutineId,
    selectRoutineForTimer,
    startEditingRoutine,
    startNewRoutine,
    duplicateRoutine,
    deleteRoutine,
  } = useAppContext();

  const theme = useMemo(() => resolveAppTheme(settings), [settings]);
  const [selectedFilter, setSelectedFilter] = useState<FilterOption>('Todas');

  const filteredRoutines = useMemo(
    () =>
      selectedFilter === 'Todas'
        ? routines
        : routines.filter((r) => r.category === selectedFilter),
    [routines, selectedFilter]
  );

  const getCategoryColor = (category: RoutineCategory): string => {
    switch (category) {
      case 'Treino':
        return settings.phaseColors.work;
      case 'Luta':
        return settings.phaseColors.exerciseRest;
      case 'Foco':
        return settings.phaseColors.seriesRest;
      default:
        return settings.phaseColors.done;
    }
  };

  const handleStart = (routine: Routine) => {
    selectRoutineForTimer(routine.id);
    navigation.navigate('Cronômetro');
  };

  const handleEdit = (routine: Routine) => {
    startEditingRoutine(routine.id);
    navigation.navigate('Editor', { mode: 'edit' });
  };

  const handleNew = () => {
    startNewRoutine();
    navigation.navigate('Editor', { mode: 'create' });
  };

  const handleDelete = (routine: Routine) => {
    if (routines.length <= 1) {
      Alert.alert(
        'Não é possível excluir',
        'Mantenha pelo menos uma rotina salva no aplicativo.'
      );
      return;
    }

    Alert.alert(
      'Excluir rotina?',
      `Tem certeza que deseja excluir "${routine.name}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: () => deleteRoutine(routine.id),
        },
      ]
    );
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerTextBlock}>
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            Suas Rotinas
          </Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            {routines.length} {routines.length === 1 ? 'rotina salva' : 'rotinas salvas'} offline
          </Text>
        </View>
        <Pressable
          style={({ pressed }) => [
            styles.newButton,
            { backgroundColor: theme.primary },
            pressed && styles.pressed,
          ]}
          onPress={handleNew}
        >
          <Ionicons name="add" size={18} color="#0B0E14" />
          <Text style={styles.newButtonText}>Nova</Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filtersRow}
      >
        {FILTERS.map((filter) => {
          const active = filter === selectedFilter;
          return (
            <Pressable
              key={filter}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active
                    ? `${theme.primary}24`
                    : theme.surface,
                  borderColor: active ? theme.primary : theme.border,
                },
              ]}
              onPress={() => setSelectedFilter(filter)}
            >
              <Text
                style={[
                  styles.filterText,
                  { color: active ? theme.primary : theme.textSecondary },
                ]}
              >
                {filter}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {filteredRoutines.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Ionicons name="folder-open-outline" size={28} color={theme.textMuted} />
          <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
            Nenhuma rotina em "{selectedFilter}"
          </Text>
          <Text style={[styles.emptyBody, { color: theme.textSecondary }]}>
            Toque em "+ Nova" para criar uma rotina personalizada.
          </Text>
        </View>
      ) : (
        filteredRoutines.map((routine) => {
          const accent = getCategoryColor(routine.category);
          const steps = compileRoutineToTimeline(routine);
          const totalSec = getTimelineTotalSeconds(steps);
          const isSelected = routine.id === activeRoutineId;
          const hasCustomSounds =
            routine.sounds && Object.keys(routine.sounds).length > 0;

          return (
            <Pressable
              key={routine.id}
              style={({ pressed }) => [
                styles.card,
                {
                  backgroundColor: theme.surface,
                  borderColor: isSelected ? accent : theme.border,
                },
                pressed && styles.cardPressed,
              ]}
              onPress={() => handleStart(routine)}
            >
              <View style={[styles.accentBar, { backgroundColor: accent }]} />
              <View style={styles.cardBody}>
                <View style={styles.cardTopRow}>
                  <View style={styles.badgesRow}>
                    <View style={[styles.categoryBadge, { borderColor: accent }]}>
                      <Text style={[styles.categoryText, { color: accent }]}>
                        {routine.category}
                      </Text>
                    </View>
                    {hasCustomSounds ? (
                      <View
                        style={[
                          styles.soundBadge,
                          { backgroundColor: theme.surfaceElevated },
                        ]}
                      >
                        <Ionicons
                          name="musical-note"
                          size={11}
                          color={theme.textSecondary}
                        />
                        <Text
                          style={[
                            styles.soundBadgeText,
                            { color: theme.textSecondary },
                          ]}
                        >
                          Sons próprios
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <Text
                    style={[
                      styles.durationText,
                      { color: theme.textSecondary },
                    ]}
                  >
                    {formatTime(totalSec)}
                  </Text>
                </View>

                <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
                  {routine.name}
                </Text>
                <Text
                  style={[styles.cardSummary, { color: theme.textSecondary }]}
                >
                  {buildRoutineSummary(routine)}
                </Text>
                <Text style={[styles.metaText, { color: theme.textMuted }]}>
                  {routine.prepSec > 0
                    ? `Preparação: ${routine.prepSec}s • `
                    : ''}
                  {steps.length} etapas compiladas
                </Text>

                <View style={styles.actionsRow}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.startButton,
                      { backgroundColor: accent },
                      pressed && styles.pressed,
                    ]}
                    onPress={() => handleStart(routine)}
                  >
                    <Ionicons name="play" size={16} color="#0B0E14" />
                    <Text style={styles.startButtonText}>Iniciar</Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.iconButton,
                      {
                        backgroundColor: theme.surfaceElevated,
                        borderColor: theme.border,
                      },
                      pressed && styles.pressed,
                    ]}
                    onPress={(e) => {
                      e.stopPropagation();
                      handleEdit(routine);
                    }}
                    accessibilityLabel={`Editar ${routine.name}`}
                  >
                    <Ionicons
                      name="create-outline"
                      size={18}
                      color={theme.textPrimary}
                    />
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.iconButton,
                      {
                        backgroundColor: theme.surfaceElevated,
                        borderColor: theme.border,
                      },
                      pressed && styles.pressed,
                    ]}
                    onPress={(e) => {
                      e.stopPropagation();
                      duplicateRoutine(routine.id);
                    }}
                    accessibilityLabel={`Duplicar ${routine.name}`}
                  >
                    <Ionicons
                      name="copy-outline"
                      size={18}
                      color={theme.textPrimary}
                    />
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.iconButton,
                      {
                        backgroundColor: theme.surfaceElevated,
                        borderColor: theme.border,
                      },
                      pressed && styles.pressed,
                    ]}
                    onPress={(e) => {
                      e.stopPropagation();
                      handleDelete(routine);
                    }}
                    accessibilityLabel={`Excluir ${routine.name}`}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={18}
                      color={theme.danger}
                    />
                  </Pressable>
                </View>
              </View>
            </Pressable>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 16,
    paddingBottom: 32,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTextBlock: { flex: 1 },
  title: { fontSize: 24, fontWeight: '800' },
  subtitle: { marginTop: 2, fontSize: 13 },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  newButtonText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0B0E14',
  },
  filtersRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    alignItems: 'center',
    gap: 6,
    padding: 28,
    borderRadius: 16,
    borderWidth: 1,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptyBody: { fontSize: 13, textAlign: 'center' },
  card: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  accentBar: { width: 6 },
  cardBody: {
    flex: 1,
    padding: 15,
    gap: 7,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  categoryBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  categoryText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  soundBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  soundBadgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  durationText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  cardTitle: {
    fontSize: 19,
    fontWeight: '800',
  },
  cardSummary: {
    fontSize: 13,
    lineHeight: 18,
  },
  metaText: {
    fontSize: 11,
    fontWeight: '600',
  },
  actionsRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  startButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
  },
  startButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0B0E14',
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.82 },
  cardPressed: { opacity: 0.9 },
});
