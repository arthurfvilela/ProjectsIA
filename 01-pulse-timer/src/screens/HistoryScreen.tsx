import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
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

import { useAppContext } from '../context/AppContext';
import { formatTime } from '../engine/timelineCompiler';
import { resolveAppTheme } from '../theme/themeResolver';
import {
  HistoryEntry,
  HistoryStatus,
  RoutineCategory,
} from '../types/models';

type PeriodFilter = 'today' | '7d' | '30d' | 'all';
type CategoryFilter = 'Todas' | RoutineCategory;

const PERIOD_OPTIONS: { id: PeriodFilter; label: string }[] = [
  { id: 'today', label: 'Hoje' },
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'all', label: 'Tudo' },
];

const CATEGORY_FILTERS: CategoryFilter[] = [
  'Todas',
  'Foco',
  'Treino',
  'Luta',
  'Outro',
];

const CATEGORIES: RoutineCategory[] = ['Treino', 'Luta', 'Foco', 'Outro'];

const STATUS_OPTIONS: { id: HistoryStatus; label: string; color: string }[] = [
  { id: 'completed', label: 'Concluído', color: '#22C55E' },
  { id: 'partial', label: 'Parcial', color: '#F97316' },
  { id: 'cancelled', label: 'Não feito', color: '#EF4444' },
];

function getStatusMeta(status: HistoryStatus) {
  return (
    STATUS_OPTIONS.find((s) => s.id === status) ?? STATUS_OPTIONS[0]
  );
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} • ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isWithinPeriod(ts: number, period: PeriodFilter): boolean {
  if (period === 'all') return true;
  const now = new Date();
  if (period === 'today') {
    const startOfDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();
    return ts >= startOfDay;
  }
  const days = period === '7d' ? 7 : 30;
  return ts >= Date.now() - days * 24 * 60 * 60 * 1000;
}

function parseIntSafe(raw: string, min: number, max: number): number {
  const n = parseInt(raw.replace(/[^0-9]/g, ''), 10);
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function HistoryScreen() {
  const {
    history,
    settings,
    routines,
    addHistoryEntry,
    updateHistoryEntry,
    deleteHistoryEntry,
  } = useAppContext();

  const theme = useMemo(() => resolveAppTheme(settings), [settings]);
  const [period, setPeriod] = useState<PeriodFilter>('7d');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('Todas');

  // Estado do modal de edição / criação manual
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftCategory, setDraftCategory] = useState<RoutineCategory>('Foco');
  const [draftStatus, setDraftStatus] = useState<HistoryStatus>('completed');
  const [draftMin, setDraftMin] = useState('25');
  const [draftSec, setDraftSec] = useState('0');
  const [draftWorkSteps, setDraftWorkSteps] = useState(1);
  const [draftTotalSteps, setDraftTotalSteps] = useState(1);
  const [draftNotes, setDraftNotes] = useState('');
  const [draftStartedAt, setDraftStartedAt] = useState<number>(Date.now());
  const [draftRoutineId, setDraftRoutineId] = useState<string>('manual');

  const filteredByPeriod = useMemo(
    () => history.filter((item) => isWithinPeriod(item.startedAt, period)),
    [history, period]
  );

  const visibleEntries = useMemo(
    () =>
      categoryFilter === 'Todas'
        ? filteredByPeriod
        : filteredByPeriod.filter((item) => item.category === categoryFilter),
    [filteredByPeriod, categoryFilter]
  );

  const stats = useMemo(() => {
    const valid = filteredByPeriod.filter((e) => e.status !== 'cancelled');
    const totalSec = valid.reduce((sum, e) => sum + e.completedDurationSec, 0);
    const byCategory: Record<RoutineCategory, number> = {
      Foco: 0,
      Treino: 0,
      Luta: 0,
      Outro: 0,
    };
    valid.forEach((e) => {
      byCategory[e.category] += 1;
    });
    const completedCount = filteredByPeriod.filter(
      (e) => e.status === 'completed'
    ).length;
    return {
      totalValid: valid.length,
      completedCount,
      totalSec,
      byCategory,
    };
  }, [filteredByPeriod]);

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

  const openCreateModal = () => {
    const defaultRoutine = routines.find((r) => r.category === 'Foco') ?? routines[0];
    setEditingId(null);
    setDraftRoutineId(defaultRoutine?.id ?? 'manual');
    setDraftName(defaultRoutine?.name ?? 'Pomodoro');
    setDraftCategory(defaultRoutine?.category ?? 'Foco');
    setDraftStatus('completed');
    setDraftMin('25');
    setDraftSec('0');
    setDraftWorkSteps(1);
    setDraftTotalSteps(1);
    setDraftNotes('');
    setDraftStartedAt(Date.now());
    setModalVisible(true);
  };

  const openEditModal = (entry: HistoryEntry) => {
    setEditingId(entry.id);
    setDraftRoutineId(entry.routineId);
    setDraftName(entry.routineName);
    setDraftCategory(entry.category);
    setDraftStatus(entry.status);
    setDraftMin(String(Math.floor(entry.completedDurationSec / 60)));
    setDraftSec(String(entry.completedDurationSec % 60));
    setDraftWorkSteps(entry.completedWorkSteps);
    setDraftTotalSteps(Math.max(1, entry.totalWorkSteps));
    setDraftNotes(entry.notes);
    setDraftStartedAt(entry.startedAt);
    setModalVisible(true);
  };

  const handleSaveEntry = () => {
    const cleanName = draftName.trim();
    if (!cleanName) {
      Alert.alert('Nome obrigatório', 'Informe o nome da sessão.');
      return;
    }

    const durationSec =
      draftStatus === 'cancelled'
        ? 0
        : parseIntSafe(draftMin, 0, 999) * 60 + parseIntSafe(draftSec, 0, 59);

    const entry: HistoryEntry = {
      id: editingId ?? `hist-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      routineId: draftRoutineId,
      routineName: cleanName,
      category: draftCategory,
      startedAt: draftStartedAt,
      finishedAt: draftStartedAt + durationSec * 1000,
      plannedDurationSec: Math.max(durationSec, 60),
      completedDurationSec: durationSec,
      completedWorkSteps: draftStatus === 'cancelled' ? 0 : draftWorkSteps,
      totalWorkSteps: Math.max(draftTotalSteps, draftWorkSteps, 1),
      status: draftStatus,
      notes: draftNotes.trim(),
    };

    if (editingId) {
      updateHistoryEntry(entry);
    } else {
      addHistoryEntry(entry);
    }
    setModalVisible(false);
  };

  const handleDeleteEntry = () => {
    if (!editingId) return;
    Alert.alert(
      'Excluir registro?',
      'Este registro será removido permanentemente do seu histórico.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: () => {
            deleteHistoryEntry(editingId);
            setModalVisible(false);
          },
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
            Histórico
          </Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Toque em qualquer registro para editar ou marcar como não feito.
          </Text>
        </View>
        <Pressable
          style={[styles.addBtn, { backgroundColor: theme.primary }]}
          onPress={openCreateModal}
        >
          <Ionicons name="add" size={18} color="#0B0E14" />
          <Text style={styles.addBtnText}>Registrar</Text>
        </Pressable>
      </View>

      {/* Filtro de período */}
      <View style={styles.periodRow}>
        {PERIOD_OPTIONS.map((opt) => {
          const active = opt.id === period;
          return (
            <Pressable
              key={opt.id}
              style={[
                styles.periodPill,
                {
                  backgroundColor: active
                    ? `${theme.primary}24`
                    : theme.surface,
                  borderColor: active ? theme.primary : theme.border,
                },
              ]}
              onPress={() => setPeriod(opt.id)}
            >
              <Text
                style={[
                  styles.periodText,
                  { color: active ? theme.primary : theme.textSecondary },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Cartão de Resumo */}
      <View
        style={[
          styles.statsCard,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <View style={styles.statsMainRow}>
          <View style={styles.statBig}>
            <Text style={[styles.statBigNum, { color: theme.primary }]}>
              {stats.totalValid}
            </Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
              sessões feitas
            </Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: theme.border }]} />
          <View style={styles.statBig}>
            <Text style={[styles.statBigNum, { color: theme.textPrimary }]}>
              {formatTime(stats.totalSec)}
            </Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
              tempo acumulado
            </Text>
          </View>
        </View>

        <View style={styles.categoryCountsRow}>
          {CATEGORIES.map((cat) => (
            <View
              key={cat}
              style={[
                styles.catCountPill,
                { backgroundColor: theme.background, borderColor: theme.border },
              ]}
            >
              <View
                style={[
                  styles.catDot,
                  { backgroundColor: getCategoryColor(cat) },
                ]}
              />
              <Text
                style={[styles.catCountText, { color: theme.textPrimary }]}
              >
                {cat === 'Foco' ? 'Pomodoro' : cat}: {stats.byCategory[cat]}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Filtro de categoria */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filtersRow}
      >
        {CATEGORY_FILTERS.map((cat) => {
          const active = cat === categoryFilter;
          return (
            <Pressable
              key={cat}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active
                    ? `${theme.primary}22`
                    : theme.surface,
                  borderColor: active ? theme.primary : theme.border,
                },
              ]}
              onPress={() => setCategoryFilter(cat)}
            >
              <Text
                style={[
                  styles.filterText,
                  { color: active ? theme.primary : theme.textSecondary },
                ]}
              >
                {cat === 'Foco' ? 'Foco / Pomodoro' : cat}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Lista de registros */}
      {visibleEntries.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Ionicons
            name="calendar-outline"
            size={30}
            color={theme.textMuted}
          />
          <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
            Nenhum registro neste período
          </Text>
          <Text style={[styles.emptyBody, { color: theme.textSecondary }]}>
            Conclua uma rotina no Cronômetro ou toque em "+ Registrar" para
            adicionar manualmente.
          </Text>
        </View>
      ) : (
        visibleEntries.map((entry) => {
          const statusMeta = getStatusMeta(entry.status);
          const catColor = getCategoryColor(entry.category);

          return (
            <Pressable
              key={entry.id}
              style={({ pressed }) => [
                styles.entryCard,
                { backgroundColor: theme.surface, borderColor: theme.border },
                pressed && styles.pressed,
              ]}
              onPress={() => openEditModal(entry)}
            >
              <View style={[styles.accentBar, { backgroundColor: catColor }]} />
              <View style={styles.entryBody}>
                <View style={styles.entryTopRow}>
                  <Text style={[styles.entryDate, { color: theme.textMuted }]}>
                    {formatDateTime(entry.startedAt)}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor: `${statusMeta.color}22`,
                        borderColor: statusMeta.color,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.statusText, { color: statusMeta.color }]}
                    >
                      {statusMeta.label}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.entryTitle, { color: theme.textPrimary }]}>
                  {entry.routineName}
                </Text>

                <View style={styles.entryMetaRow}>
                  <Text
                    style={[styles.entryMeta, { color: theme.textSecondary }]}
                  >
                    {entry.category === 'Foco' ? 'Foco / Pomodoro' : entry.category}
                  </Text>
                  <Text
                    style={[styles.entryMeta, { color: theme.textSecondary }]}
                  >
                    • {formatTime(entry.completedDurationSec)}
                  </Text>
                  <Text
                    style={[styles.entryMeta, { color: theme.textSecondary }]}
                  >
                    • {entry.completedWorkSteps}/{entry.totalWorkSteps} etapas
                  </Text>
                </View>

                {entry.notes ? (
                  <Text
                    style={[styles.entryNotes, { color: theme.textMuted }]}
                    numberOfLines={2}
                  >
                    “{entry.notes}”
                  </Text>
                ) : null}
              </View>
              <View style={styles.editIconCol}>
                <Ionicons
                  name="create-outline"
                  size={18}
                  color={theme.textMuted}
                />
              </View>
            </Pressable>
          );
        })
      )}

      {/* Modal de edição / criação manual */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setModalVisible(false)}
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
                {editingId ? 'Editar Registro' : 'Novo Registro Manual'}
              </Text>
              <Pressable onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={24} color={theme.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalForm}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Nome da sessão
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
                  value={draftName}
                  onChangeText={setDraftName}
                  placeholder="Ex: Pomodoro, HIIT 4×5..."
                  placeholderTextColor={theme.textMuted}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Categoria
                </Text>
                <View style={styles.chipsRow}>
                  {CATEGORIES.map((cat) => {
                    const active = draftCategory === cat;
                    return (
                      <Pressable
                        key={cat}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active
                              ? `${theme.primary}22`
                              : theme.background,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                        onPress={() => setDraftCategory(cat)}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: active ? theme.primary : theme.textSecondary },
                          ]}
                        >
                          {cat}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Status
                </Text>
                <View style={styles.chipsRow}>
                  {STATUS_OPTIONS.map((opt) => {
                    const active = draftStatus === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active
                              ? `${opt.color}24`
                              : theme.background,
                            borderColor: active ? opt.color : theme.border,
                          },
                        ]}
                        onPress={() => setDraftStatus(opt.id)}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: active ? opt.color : theme.textSecondary },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {draftStatus !== 'cancelled' ? (
                <>
                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: theme.textSecondary }]}>
                      Tempo realizado
                    </Text>
                    <View style={styles.timeRow}>
                      <View style={styles.timeBox}>
                        <TextInput
                          style={[
                            styles.timeInput,
                            {
                              color: theme.textPrimary,
                              backgroundColor: theme.background,
                              borderColor: theme.border,
                            },
                          ]}
                          keyboardType="number-pad"
                          value={draftMin}
                          onChangeText={setDraftMin}
                        />
                        <Text
                          style={[styles.timeUnit, { color: theme.textMuted }]}
                        >
                          min
                        </Text>
                      </View>
                      <View style={styles.timeBox}>
                        <TextInput
                          style={[
                            styles.timeInput,
                            {
                              color: theme.textPrimary,
                              backgroundColor: theme.background,
                              borderColor: theme.border,
                            },
                          ]}
                          keyboardType="number-pad"
                          value={draftSec}
                          onChangeText={setDraftSec}
                        />
                        <Text
                          style={[styles.timeUnit, { color: theme.textMuted }]}
                        >
                          seg
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: theme.textSecondary }]}>
                      Etapas / ciclos concluídos
                    </Text>
                    <View style={styles.stepperRow}>
                      <Pressable
                        style={[
                          styles.stepBtn,
                          { backgroundColor: theme.surfaceElevated },
                        ]}
                        onPress={() =>
                          setDraftWorkSteps((n) => Math.max(0, n - 1))
                        }
                      >
                        <Text
                          style={[styles.stepBtnText, { color: theme.textPrimary }]}
                        >
                          -1
                        </Text>
                      </Pressable>
                      <Text
                        style={[styles.stepVal, { color: theme.textPrimary }]}
                      >
                        {draftWorkSteps} / {Math.max(draftTotalSteps, draftWorkSteps)}
                      </Text>
                      <Pressable
                        style={[
                          styles.stepBtn,
                          { backgroundColor: theme.surfaceElevated },
                        ]}
                        onPress={() => setDraftWorkSteps((n) => n + 1)}
                      >
                        <Text
                          style={[styles.stepBtnText, { color: theme.textPrimary }]}
                        >
                          +1
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                </>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Observação (opcional)
                </Text>
                <TextInput
                  style={[
                    styles.notesInput,
                    {
                      color: theme.textPrimary,
                      backgroundColor: theme.background,
                      borderColor: theme.border,
                    },
                  ]}
                  multiline
                  value={draftNotes}
                  onChangeText={setDraftNotes}
                  placeholder="Ex: soltei o timer mas fiz só metade..."
                  placeholderTextColor={theme.textMuted}
                />
              </View>

              <View style={styles.modalActions}>
                {editingId ? (
                  <Pressable
                    style={[
                      styles.deleteBtn,
                      {
                        backgroundColor: `${theme.danger}1F`,
                        borderColor: theme.danger,
                      },
                    ]}
                    onPress={handleDeleteEntry}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={18}
                      color={theme.danger}
                    />
                  </Pressable>
                ) : null}
                <Pressable
                  style={[styles.saveBtn, { backgroundColor: theme.primary }]}
                  onPress={handleSaveEntry}
                >
                  <Ionicons name="checkmark" size={18} color="#0B0E14" />
                  <Text style={styles.saveBtnText}>Salvar Registro</Text>
                </Pressable>
              </View>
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
    padding: 16,
    paddingBottom: 34,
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
  subtitle: { marginTop: 2, fontSize: 12, lineHeight: 17 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  addBtnText: { fontSize: 13, fontWeight: '800', color: '#0B0E14' },
  periodRow: {
    flexDirection: 'row',
    gap: 8,
  },
  periodPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  periodText: { fontSize: 12, fontWeight: '700' },
  statsCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 14,
  },
  statsMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statBig: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statBigNum: {
    fontSize: 26,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  statLabel: { fontSize: 12, fontWeight: '600' },
  statDivider: { width: 1, height: 36 },
  categoryCountsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  catCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  catDot: { width: 8, height: 8, borderRadius: 4 },
  catCountText: { fontSize: 12, fontWeight: '700' },
  filtersRow: { gap: 8, paddingVertical: 2 },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterText: { fontSize: 12, fontWeight: '700' },
  emptyCard: {
    alignItems: 'center',
    gap: 8,
    padding: 28,
    borderRadius: 16,
    borderWidth: 1,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptyBody: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  entryCard: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  accentBar: { width: 5 },
  entryBody: {
    flex: 1,
    padding: 13,
    gap: 5,
  },
  entryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  entryDate: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statusBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  statusText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  entryTitle: { fontSize: 16, fontWeight: '800' },
  entryMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  entryMeta: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  entryNotes: { fontSize: 12, fontStyle: 'italic', marginTop: 2 },
  editIconCol: {
    justifyContent: 'center',
    paddingRight: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '86%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalForm: { gap: 14, paddingBottom: 16 },
  fieldGroup: { gap: 6 },
  label: { fontSize: 12, fontWeight: '700' },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '600',
  },
  notesInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 72,
    textAlignVertical: 'top',
  },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: '700' },
  timeRow: { flexDirection: 'row', gap: 12 },
  timeBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  timeInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  timeUnit: { fontSize: 13, fontWeight: '700' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  stepBtnText: { fontSize: 14, fontWeight: '800' },
  stepVal: {
    fontSize: 16,
    fontWeight: '800',
    minWidth: 56,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  deleteBtn: {
    width: 48,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 12,
  },
  saveBtnText: { fontSize: 14, fontWeight: '800', color: '#0B0E14' },
  pressed: { opacity: 0.85 },
});
