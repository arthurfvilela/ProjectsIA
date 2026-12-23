import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import appConfig from '../../app.json';
import {
  BUILTIN_SOUNDS,
  SOUND_EVENT_LABELS,
  SOUND_EVENT_ORDER,
  getSoundLabel,
} from '../audio/soundEngine';
import { useAppContext } from '../context/AppContext';
import {
  exportBackupToJson,
  importBackupFromJson,
} from '../storage/appStorage';
import { PHASE_COLOR_PALETTE, PHASE_LABELS } from '../theme/colors';
import { resolveAppTheme } from '../theme/themeResolver';
import { PhaseType, SoundEventKey, ThemeStyle } from '../types/models';

const THEME_OPTIONS: { id: ThemeStyle; label: string; desc: string }[] = [
  {
    id: 'dark-high-contrast',
    label: 'Escuro Alto Contraste',
    desc: 'Padrão para academia',
  },
  {
    id: 'minimal-light',
    label: 'Minimalista Claro',
    desc: 'Ótimo para Pomodoro',
  },
  {
    id: 'full-color',
    label: 'Tela Colorida',
    desc: 'Fundo muda por fase',
  },
];

const PHASE_ORDER: PhaseType[] = [
  'prep',
  'work',
  'exerciseRest',
  'seriesRest',
  'done',
];

export function SettingsScreen() {
  const {
    routines,
    settings,
    history,
    customSounds,
    allSounds,
    updateSettings,
    updatePhaseColor,
    resetAppearance,
    importCustomSound,
    deleteCustomSound,
    previewSound,
    applyImportedBackup,
  } = useAppContext();

  const theme = useMemo(() => resolveAppTheme(settings), [settings]);
  const [editingPhase, setEditingPhase] = useState<PhaseType | null>(null);
  const [mappingEvent, setMappingEvent] = useState<SoundEventKey | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);

  const handleImportAudio = async () => {
    try {
      setBusyMessage('Importando áudio...');
      const added = await importCustomSound();
      if (added) {
        Alert.alert(
          'Som importado!',
          `"${added.label}" foi salvo no app e já pode ser escolhido em qualquer evento ou rotina.`
        );
      }
    } catch (error) {
      Alert.alert(
        'Erro ao importar som',
        error instanceof Error ? error.message : 'Tente outro arquivo .mp3 ou .wav.'
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleDeleteAudio = (soundId: string, label: string) => {
    Alert.alert(
      'Remover som importado?',
      `Deseja remover "${label}" da sua biblioteca?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Remover',
          style: 'destructive',
          onPress: () => {
            deleteCustomSound(soundId);
          },
        },
      ]
    );
  };

  const handleExportBackup = async () => {
    try {
      setBusyMessage('Gerando backup JSON...');
      const shared = await exportBackupToJson(routines, settings, history);
      if (!shared) {
        Alert.alert(
          'Compartilhamento indisponível',
          'Este dispositivo não suporta compartilhar arquivos no momento.'
        );
      }
    } catch (error) {
      Alert.alert(
        'Erro ao exportar',
        error instanceof Error ? error.message : 'Não foi possível gerar o backup.'
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleImportBackup = async () => {
    try {
      setBusyMessage('Lendo backup...');
      const data = await importBackupFromJson();
      if (!data) return;

      Alert.alert(
        'Importar backup?',
        `Foram encontradas ${data.routines.length} rotinas${
          data.history ? ` e ${data.history.length} registros no histórico` : ''
        }. Isso substituirá sua lista atual.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Importar',
            onPress: () => {
              applyImportedBackup(data);
              Alert.alert('Backup restaurado!', 'Seus dados foram atualizados.');
            },
          },
        ]
      );
    } catch (error) {
      Alert.alert(
        'Arquivo inválido',
        error instanceof Error
          ? error.message
          : 'Não foi possível ler este backup JSON.'
      );
    } finally {
      setBusyMessage(null);
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {busyMessage ? (
        <View
          style={[
            styles.busyBanner,
            { backgroundColor: theme.surfaceElevated, borderColor: theme.primary },
          ]}
        >
          <Text style={[styles.busyText, { color: theme.textPrimary }]}>
            {busyMessage}
          </Text>
        </View>
      ) : null}

      {/* Comportamento durante a sessão */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Comportamento durante a sessão
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <ToggleRow
            label="Manter tela sempre acesa"
            description="Impede o celular de bloquear enquanto o timer roda."
            value={settings.keepScreenAwake}
            onValueChange={(v) => updateSettings({ keepScreenAwake: v })}
            theme={theme}
            hasBorder
          />
          <ToggleRow
            label="Continuar contando em segundo plano"
            description="Se minimizar, calcula o tempo exato ao voltar."
            value={settings.continueInBackground}
            onValueChange={(v) => updateSettings({ continueInBackground: v })}
            theme={theme}
            hasBorder
          />
          <ToggleRow
            label="Não pausar Spotify / música externa"
            description="Toca sinos e gongos por cima da sua música (duckOthers)."
            value={settings.mixWithExternalAudio}
            onValueChange={(v) => updateSettings({ mixWithExternalAudio: v })}
            theme={theme}
            hasBorder
          />
          <ToggleRow
            label="Bips nos últimos 3 segundos"
            description="Avisa 3-2-1 antes de cada mudança de fase."
            value={settings.countdownBeeps}
            onValueChange={(v) => updateSettings({ countdownBeeps: v })}
            theme={theme}
            hasBorder
          />
          <ToggleRow
            label="Vibração tátil (Haptics)"
            description="Vibração curta nas trocas de fase e contagem final."
            value={settings.hapticsEnabled}
            onValueChange={(v) => updateSettings({ hapticsEnabled: v })}
            theme={theme}
            hasBorder
          />
          <ToggleRow
            label="Timer na barra de notificações"
            description="Mostra a fase atual, horário de término e próximo passo na barra."
            value={settings.showTimerNotification}
            onValueChange={(v) => updateSettings({ showTimerNotification: v })}
            theme={theme}
            hasBorder
          />
          <ToggleRow
            label="Alertas sonoros em outros apps"
            description="Toca o som e avisa nas trocas de fase mesmo usando outro aplicativo."
            value={
              settings.backgroundSoundAlerts && settings.continueInBackground
            }
            onValueChange={(v) => updateSettings({ backgroundSoundAlerts: v })}
            disabled={!settings.continueInBackground}
            theme={theme}
          />
        </View>
      </View>

      {/* Aparência & Cores */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Aparência
          </Text>
          <Pressable onPress={resetAppearance}>
            <Text style={[styles.resetLink, { color: theme.primary }]}>
              Restaurar padrão
            </Text>
          </Pressable>
        </View>

        <View style={styles.themeGrid}>
          {THEME_OPTIONS.map((opt) => {
            const active = settings.themeStyle === opt.id;
            return (
              <Pressable
                key={opt.id}
                style={[
                  styles.themeCard,
                  {
                    backgroundColor: active
                      ? `${theme.primary}20`
                      : theme.surface,
                    borderColor: active ? theme.primary : theme.border,
                  },
                ]}
                onPress={() => updateSettings({ themeStyle: opt.id })}
              >
                <Text
                  style={[
                    styles.themeCardTitle,
                    { color: active ? theme.primary : theme.textPrimary },
                  ]}
                >
                  {opt.label}
                </Text>
                <Text
                  style={[styles.themeCardDesc, { color: theme.textSecondary }]}
                >
                  {opt.desc}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.cardSubHeader, { color: theme.textMuted }]}>
            Cores por fase (toque para trocar)
          </Text>
          {PHASE_ORDER.map((phase, idx) => (
            <Pressable
              key={phase}
              style={[
                styles.rowItem,
                idx < PHASE_ORDER.length - 1 && {
                  borderBottomWidth: 1,
                  borderBottomColor: theme.border,
                },
              ]}
              onPress={() => setEditingPhase(phase)}
            >
              <View style={styles.rowLeft}>
                <View
                  style={[
                    styles.colorSwatch,
                    { backgroundColor: settings.phaseColors[phase] },
                  ]}
                />
                <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>
                  {PHASE_LABELS[phase]}
                </Text>
              </View>
              <Ionicons
                name="color-palette-outline"
                size={18}
                color={theme.textMuted}
              />
            </Pressable>
          ))}
        </View>
      </View>

      {/* Sons Padrão Globais */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Sons padrão por evento
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          {SOUND_EVENT_ORDER.map((eventKey, idx) => {
            const soundId = settings.defaultSounds[eventKey];
            return (
              <View
                key={eventKey}
                style={[
                  styles.rowItem,
                  idx < SOUND_EVENT_ORDER.length - 1 && {
                    borderBottomWidth: 1,
                    borderBottomColor: theme.border,
                  },
                ]}
              >
                <Pressable
                  style={styles.eventInfo}
                  onPress={() => setMappingEvent(eventKey)}
                >
                  <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>
                    {SOUND_EVENT_LABELS[eventKey]}
                  </Text>
                  <Text
                    style={[
                      styles.rowDescription,
                      { color: theme.textSecondary },
                    ]}
                  >
                    {getSoundLabel(soundId, customSounds)}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.playIconBtn,
                    { backgroundColor: theme.surfaceElevated },
                  ]}
                  onPress={() => previewSound(soundId)}
                >
                  <Ionicons name="play" size={16} color={theme.primary} />
                </Pressable>
              </View>
            );
          })}
        </View>
      </View>

      {/* Biblioteca de Sons + Importação */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Biblioteca de sons
          </Text>
          <Pressable
            style={[
              styles.importBtn,
              { backgroundColor: theme.primary },
            ]}
            onPress={handleImportAudio}
          >
            <Ionicons name="add" size={16} color="#0B0E14" />
            <Text style={styles.importBtnText}>Importar .mp3/.wav</Text>
          </Pressable>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.cardSubHeader, { color: theme.textMuted }]}>
            Seus áudios importados ({customSounds.length})
          </Text>
          {customSounds.length === 0 ? (
            <Text style={[styles.emptyHint, { color: theme.textSecondary }]}>
              Nenhum áudio importado ainda. Toque em "+ Importar .mp3/.wav".
            </Text>
          ) : (
            customSounds.map((sound, idx) => (
              <View
                key={sound.id}
                style={[
                  styles.rowItem,
                  idx < customSounds.length - 1 && {
                    borderBottomWidth: 1,
                    borderBottomColor: theme.border,
                  },
                ]}
              >
                <View style={styles.eventInfo}>
                  <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>
                    {sound.label}
                  </Text>
                  <Text
                    style={[
                      styles.rowDescription,
                      { color: theme.textSecondary },
                    ]}
                  >
                    {sound.description}
                  </Text>
                </View>
                <View style={styles.inlineBtns}>
                  <Pressable
                    style={[
                      styles.playIconBtn,
                      { backgroundColor: theme.surfaceElevated },
                    ]}
                    onPress={() => previewSound(sound.id)}
                  >
                    <Ionicons name="play" size={15} color={theme.primary} />
                  </Pressable>
                  <Pressable
                    style={[
                      styles.playIconBtn,
                      { backgroundColor: theme.surfaceElevated },
                    ]}
                    onPress={() => handleDeleteAudio(sound.id, sound.label)}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={15}
                      color={theme.danger}
                    />
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.cardSubHeader, { color: theme.textMuted }]}>
            Sons embutidos ({BUILTIN_SOUNDS.length})
          </Text>
          {BUILTIN_SOUNDS.map((sound, idx) => (
            <View
              key={sound.id}
              style={[
                styles.rowItem,
                idx < BUILTIN_SOUNDS.length - 1 && {
                  borderBottomWidth: 1,
                  borderBottomColor: theme.border,
                },
              ]}
            >
              <View style={styles.eventInfo}>
                <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>
                  {sound.label}
                </Text>
                <Text
                  style={[
                    styles.rowDescription,
                    { color: theme.textSecondary },
                  ]}
                >
                  {sound.description}
                </Text>
              </View>
              <Pressable
                style={[
                  styles.playIconBtn,
                  { backgroundColor: theme.surfaceElevated },
                ]}
                onPress={() => previewSound(sound.id)}
              >
                <Ionicons name="play" size={15} color={theme.primary} />
              </Pressable>
            </View>
          ))}
        </View>
      </View>

      {/* Backup Offline JSON */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Backup offline (JSON)
        </Text>
        <View style={styles.backupRow}>
          <Pressable
            style={[
              styles.backupBtn,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
            onPress={handleExportBackup}
          >
            <Ionicons
              name="share-outline"
              size={18}
              color={settings.phaseColors.seriesRest}
            />
            <Text style={[styles.backupBtnText, { color: theme.textPrimary }]}>
              Exportar JSON
            </Text>
          </Pressable>

          <Pressable
            style={[
              styles.backupBtn,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
            onPress={handleImportBackup}
          >
            <Ionicons
              name="download-outline"
              size={18}
              color={theme.primary}
            />
            <Text style={[styles.backupBtnText, { color: theme.textPrimary }]}>
              Importar JSON
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Rodapé com versão do aplicativo */}
      <Text style={[styles.versionFooter, { color: theme.textMuted }]}>
        BalanceTimer v{appConfig.expo.version ?? '1.1.0'}
      </Text>

      {/* Modal: escolher cor de uma fase */}
      <Modal
        visible={editingPhase !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setEditingPhase(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
              Cor para {editingPhase ? PHASE_LABELS[editingPhase] : ''}
            </Text>
            <View style={styles.paletteGrid}>
              {PHASE_COLOR_PALETTE.map((swatch) => {
                const selected =
                  editingPhase && settings.phaseColors[editingPhase] === swatch.hex;
                return (
                  <Pressable
                    key={swatch.hex}
                    style={[
                      styles.paletteItem,
                      {
                        borderColor: selected ? theme.textPrimary : theme.border,
                        backgroundColor: theme.background,
                      },
                    ]}
                    onPress={() => {
                      if (editingPhase) {
                        updatePhaseColor(editingPhase, swatch.hex);
                      }
                      setEditingPhase(null);
                    }}
                  >
                    <View
                      style={[
                        styles.paletteCircle,
                        { backgroundColor: swatch.hex },
                      ]}
                    />
                    <Text
                      style={[
                        styles.paletteLabel,
                        { color: theme.textPrimary },
                      ]}
                    >
                      {swatch.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              style={[
                styles.closeModalBtn,
                { backgroundColor: theme.surfaceElevated },
              ]}
              onPress={() => setEditingPhase(null)}
            >
              <Text style={[styles.closeModalText, { color: theme.textPrimary }]}>
                Fechar
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Modal: mapear som global de um evento */}
      <Modal
        visible={mappingEvent !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setMappingEvent(null)}
      >
        <View style={styles.modalBackdropBottom}>
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                {mappingEvent ? SOUND_EVENT_LABELS[mappingEvent] : ''}
              </Text>
              <Pressable onPress={() => setMappingEvent(null)}>
                <Ionicons name="close" size={24} color={theme.textSecondary} />
              </Pressable>
            </View>
            <ScrollView>
              {allSounds.map((sound) => {
                const selected =
                  mappingEvent &&
                  settings.defaultSounds[mappingEvent] === sound.id;
                return (
                  <View
                    key={sound.id}
                    style={[
                      styles.soundOption,
                      {
                        borderColor: selected ? theme.primary : theme.border,
                        backgroundColor: theme.background,
                      },
                    ]}
                  >
                    <Pressable
                      style={styles.eventInfo}
                      onPress={() => {
                        if (mappingEvent) {
                          updateSettings({
                            defaultSounds: {
                              ...settings.defaultSounds,
                              [mappingEvent]: sound.id,
                            },
                          });
                        }
                        setMappingEvent(null);
                      }}
                    >
                      <Text
                        style={[styles.rowLabel, { color: theme.textPrimary }]}
                      >
                        {sound.label}
                      </Text>
                      <Text
                        style={[
                          styles.rowDescription,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {sound.description}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.playIconBtn,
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

interface ToggleRowProps {
  label: string;
  description: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  theme: ReturnType<typeof resolveAppTheme>;
  hasBorder?: boolean;
  disabled?: boolean;
}

function ToggleRow({
  label,
  description,
  value,
  onValueChange,
  theme,
  hasBorder,
  disabled,
}: ToggleRowProps) {
  return (
    <View
      style={[
        styles.rowItem,
        disabled && styles.rowDisabled,
        hasBorder && {
          borderBottomWidth: 1,
          borderBottomColor: theme.border,
        },
      ]}
    >
      <View style={styles.eventInfo}>
        <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>
          {label}
        </Text>
        <Text style={[styles.rowDescription, { color: theme.textSecondary }]}>
          {description}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{
          false: theme.border,
          true: `${theme.primary}88`,
        }}
        thumbColor={value ? theme.primary : theme.textSecondary}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 16,
    paddingBottom: 38,
    gap: 20,
  },
  busyBanner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
  },
  busyText: { fontSize: 13, fontWeight: '700' },
  section: { gap: 10 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  resetLink: { fontSize: 12, fontWeight: '700' },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  cardSubHeader: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  versionFooter: {
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  colorSwatch: { width: 18, height: 18, borderRadius: 9 },
  eventInfo: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 14, fontWeight: '700' },
  rowDescription: { fontSize: 12, lineHeight: 17 },
  themeGrid: { gap: 8 },
  themeCard: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 2,
  },
  themeCardTitle: { fontSize: 14, fontWeight: '800' },
  themeCardDesc: { fontSize: 12 },
  playIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineBtns: { flexDirection: 'row', gap: 6 },
  importBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  importBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0B0E14',
  },
  emptyHint: {
    fontSize: 13,
    paddingHorizontal: 14,
    paddingBottom: 14,
    paddingTop: 4,
  },
  backupRow: { flexDirection: 'row', gap: 10 },
  backupBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 14,
  },
  backupBtnText: { fontSize: 13, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: 20,
  },
  modalBackdropBottom: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalBox: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  modalSheet: {
    maxHeight: '75%',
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
    gap: 10,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', flex: 1 },
  paletteGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  paletteItem: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  paletteCircle: { width: 18, height: 18, borderRadius: 9 },
  paletteLabel: { fontSize: 13, fontWeight: '700' },
  closeModalBtn: {
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  closeModalText: { fontSize: 14, fontWeight: '700' },
  soundOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
});
