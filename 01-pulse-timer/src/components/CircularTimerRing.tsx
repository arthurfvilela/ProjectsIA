import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

interface CircularTimerRingProps {
  size?: number;
  strokeWidth?: number;
  /** Progresso de 0 (início, 12h) até 1 (volta completa). */
  progress: number;
  activeColor: string;
  trackColor: string;
  fillColor: string;
  pointerCoreColor?: string;
  children: React.ReactNode;
}

/**
 * Anel circular animado em SVG que gira no sentido horário como um ponteiro de relógio.
 *
 * Como funciona por baixo do capô:
 * 1. O arco colorido usa `strokeDasharray = circunferência` e
 *    `strokeDashoffset = circunferência * (1 - progress)` — revelando o círculo aos poucos.
 * 2. A bolinha (ponteiro) na ponta do arco usa trigonometria simples (`cos` e `sin`)
 *    para orbitar exatamente no mesmo ângulo da borda do progresso.
 */
export function CircularTimerRing({
  size = 284,
  strokeWidth = 12,
  progress,
  activeColor,
  trackColor,
  fillColor,
  pointerCoreColor = '#FFFFFF',
  children,
}: CircularTimerRingProps) {
  const clamped = Math.max(0, Math.min(1, progress));
  const center = size / 2;
  // Folga extra de 12px para o ponteiro e seu halo suave nunca cortarem nas bordas do SVG.
  const radius = (size - strokeWidth - 14) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - clamped);

  // Começa no topo (12 horas = -90° = -PI/2) e avança no sentido horário até +360°.
  const angleRad = -Math.PI / 2 + clamped * 2 * Math.PI;
  const dotX = center + radius * Math.cos(angleRad);
  const dotY = center + radius * Math.sin(angleRad);

  return (
    <View style={[styles.wrapper, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        {/* Fundo interno do relógio */}
        <Circle
          cx={center}
          cy={center}
          r={Math.max(1, radius - strokeWidth / 2)}
          fill={fillColor}
        />

        {/* Trilho circular de fundo */}
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />

        {/* Arco de progresso girando a partir das 12 horas */}
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={activeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeOpacity={clamped > 0.002 ? 1 : 0}
          fill="none"
          rotation={-90}
          origin={`${center}, ${center}`}
        />

        {/* Ponteiro (halo + ponto brilhante) orbitando a borda do arco */}
        <Circle
          cx={dotX}
          cy={dotY}
          r={strokeWidth * 0.95}
          fill={activeColor}
          fillOpacity={0.28}
        />
        <Circle
          cx={dotX}
          cy={dotY}
          r={strokeWidth * 0.56}
          fill={activeColor}
        />
        <Circle
          cx={dotX}
          cy={dotY}
          r={strokeWidth * 0.24}
          fill={pointerCoreColor}
        />
      </Svg>

      <View
        style={[
          styles.innerContent,
          { paddingHorizontal: strokeWidth + 24 },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerContent: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
});
