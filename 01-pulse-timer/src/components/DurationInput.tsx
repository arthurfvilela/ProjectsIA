import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { ResolvedAppTheme } from '../theme/themeResolver';

function sanitizeDigits(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

interface NumericInputProps {
  value: number;
  min: number;
  max: number;
  onChangeValue: (next: number) => void;
  theme: ResolvedAppTheme;
  width?: number;
  suffix?: string;
}

/**
 * Campo numérico que PERMITE ficar vazio enquanto o usuário digita.
 *
 * O problema anterior era forçar o número imediatamente a cada tecla:
 * ao apagar o último dígito, ele voltava para "1" ou "0" e atrapalhava a digitação.
 * Aqui mantemos um texto local (`text`) enquanto o campo tem foco e só
 * normalizamos para dentro de [min, max] quando o usuário sai do campo (`onBlur`).
 */
export function NumericInput({
  value,
  min,
  max,
  onChangeValue,
  theme,
  width = 52,
  suffix,
}: NumericInputProps) {
  const [text, setText] = useState(String(value));
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setText(String(value));
    }
  }, [value]);

  const handleChangeText = (raw: string) => {
    const clean = sanitizeDigits(raw);
    setText(clean);
    if (clean === '') return;

    const parsed = parseInt(clean, 10);
    if (!Number.isNaN(parsed)) {
      onChangeValue(Math.max(min, Math.min(max, parsed)));
    }
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    const parsed = parseInt(text, 10);
    const normalized =
      text === '' || Number.isNaN(parsed)
        ? min
        : Math.max(min, Math.min(max, parsed));
    setText(String(normalized));
    onChangeValue(normalized);
  };

  return (
    <View style={styles.numericWrap}>
      <TextInput
        style={[
          styles.numericInput,
          {
            width,
            color: theme.textPrimary,
            backgroundColor: theme.background,
            borderColor: theme.border,
          },
        ]}
        keyboardType="number-pad"
        selectTextOnFocus
        value={text}
        placeholder={String(min)}
        placeholderTextColor={theme.textMuted}
        onFocus={() => {
          isFocusedRef.current = true;
        }}
        onChangeText={handleChangeText}
        onBlur={handleBlur}
      />
      {suffix ? (
        <Text style={[styles.unitText, { color: theme.textMuted }]}>
          {suffix}
        </Text>
      ) : null}
    </View>
  );
}

interface DurationInputProps {
  totalSeconds: number;
  minSeconds?: number;
  maxSeconds?: number;
  onChangeSeconds: (nextSeconds: number) => void;
  theme: ResolvedAppTheme;
  compact?: boolean;
}

/**
 * Seletor de duração em Minutos + Segundos (`[mm] min  [ss] seg`).
 *
 * Ambos os campos podem ficar vazios livremente enquanto você apaga e digita o novo valor.
 * Ao sair do campo (`onBlur`), valores como `90 seg` são normalizados automaticamente
 * para `1 min 30 seg` e respeitam [minSeconds, maxSeconds].
 */
export function DurationInput({
  totalSeconds,
  minSeconds = 0,
  maxSeconds = 7200,
  onChangeSeconds,
  theme,
  compact = false,
}: DurationInputProps) {
  const safeTotal = Math.max(0, Math.round(totalSeconds));
  const [minText, setMinText] = useState(String(Math.floor(safeTotal / 60)));
  const [secText, setSecText] = useState(String(safeTotal % 60));

  const minFocusedRef = useRef(false);
  const secFocusedRef = useRef(false);

  // Sincroniza quando o valor muda externamente (botões -5/+5, presets, Aplicar a todos).
  useEffect(() => {
    if (!minFocusedRef.current && !secFocusedRef.current) {
      const safe = Math.max(0, Math.round(totalSeconds));
      setMinText(String(Math.floor(safe / 60)));
      setSecText(String(safe % 60));
    }
  }, [totalSeconds]);

  const emitIfValid = (mStr: string, sStr: string) => {
    if (mStr === '' && sStr === '') return;
    const m = mStr === '' ? 0 : parseInt(mStr, 10) || 0;
    const s = sStr === '' ? 0 : parseInt(sStr, 10) || 0;
    const rawTotal = m * 60 + s;
    const clamped = Math.max(minSeconds, Math.min(maxSeconds, rawTotal));
    onChangeSeconds(clamped);
  };

  const handleMinChange = (raw: string) => {
    const clean = sanitizeDigits(raw);
    setMinText(clean);
    emitIfValid(clean, secText);
  };

  const handleSecChange = (raw: string) => {
    const clean = sanitizeDigits(raw);
    setSecText(clean);
    emitIfValid(minText, clean);
  };

  const normalizeOnBlur = () => {
    const m = minText === '' ? 0 : parseInt(minText, 10) || 0;
    const s = secText === '' ? 0 : parseInt(secText, 10) || 0;
    const normalized = Math.max(minSeconds, Math.min(maxSeconds, m * 60 + s));
    setMinText(String(Math.floor(normalized / 60)));
    setSecText(String(normalized % 60));
    onChangeSeconds(normalized);
  };

  const inputWidth = compact ? 44 : 48;

  return (
    <View style={styles.durationRow}>
      <View style={styles.unitGroup}>
        <TextInput
          style={[
            styles.timeInput,
            compact && styles.timeInputCompact,
            {
              width: inputWidth,
              color: theme.textPrimary,
              backgroundColor: theme.background,
              borderColor: theme.border,
            },
          ]}
          keyboardType="number-pad"
          selectTextOnFocus
          value={minText}
          placeholder="0"
          placeholderTextColor={theme.textMuted}
          onFocus={() => {
            minFocusedRef.current = true;
          }}
          onChangeText={handleMinChange}
          onBlur={() => {
            minFocusedRef.current = false;
            normalizeOnBlur();
          }}
        />
        <Text style={[styles.unitText, { color: theme.textMuted }]}>min</Text>
      </View>

      <View style={styles.unitGroup}>
        <TextInput
          style={[
            styles.timeInput,
            compact && styles.timeInputCompact,
            {
              width: inputWidth,
              color: theme.textPrimary,
              backgroundColor: theme.background,
              borderColor: theme.border,
            },
          ]}
          keyboardType="number-pad"
          selectTextOnFocus
          value={secText}
          placeholder="0"
          placeholderTextColor={theme.textMuted}
          onFocus={() => {
            secFocusedRef.current = true;
          }}
          onChangeText={handleSecChange}
          onBlur={() => {
            secFocusedRef.current = false;
            normalizeOnBlur();
          }}
        />
        <Text style={[styles.unitText, { color: theme.textMuted }]}>seg</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  numericWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  numericInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 6,
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  durationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  unitGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timeInput: {
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 7,
    paddingHorizontal: 6,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  timeInputCompact: {
    paddingVertical: 6,
    fontSize: 13,
  },
  unitText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
