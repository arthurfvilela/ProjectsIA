import { Routine, TimelineStep } from '../types/models';

/**
 * Compilador de Blocos -> Linha do Tempo linear.
 *
 * Por que fazer isso?
 * Em vez de o cronômetro lidar com vários loops aninhados (bloco/série/exercício/descanso),
 * nós expandimos a rotina inteira em uma lista simples de passos.
 * Isso deixa muito mais fácil mostrar "Próximo: ...", pular/voltar etapas,
 * calcular a duração total e manter o relógio preciso em segundo plano.
 */
export function compileRoutineToTimeline(routine: Routine): TimelineStep[] {
  const steps: TimelineStep[] = [];
  const totalBlocks = routine.blocks.length;

  if (routine.prepSec > 0) {
    const firstBlock = routine.blocks[0];
    const firstExerciseName = firstBlock?.exercises[0]?.name ?? 'Início';
    steps.push({
      index: steps.length,
      phase: 'prep',
      title: 'Prepare-se!',
      subtitle: `A seguir: ${firstExerciseName}`,
      durationSec: Math.max(1, Math.round(routine.prepSec)),
      blockName: firstBlock?.name ?? 'Preparação',
      blockIndex: 0,
      totalBlocks,
      seriesIndex: 0,
      totalSeries: firstBlock?.seriesCount ?? 0,
      exerciseIndex: 0,
      totalExercises: firstBlock?.exercises.length ?? 0,
      soundEvent: 'countdownTick',
    });
  }

  routine.blocks.forEach((block, blockIndex) => {
    const totalSeries = Math.max(1, Math.round(block.seriesCount));
    const exercises = block.exercises.filter((ex) => ex.durationSec > 0);
    const totalExercises = exercises.length;

    if (totalExercises === 0) {
      return;
    }

    for (let seriesIdx = 0; seriesIdx < totalSeries; seriesIdx++) {
      const seriesNumber = seriesIdx + 1;

      exercises.forEach((exercise, exerciseIdx) => {
        const exerciseNumber = exerciseIdx + 1;

        steps.push({
          index: steps.length,
          phase: 'work',
          title: exercise.name.trim() || `Exercício ${exerciseNumber}`,
          subtitle:
            totalBlocks > 1
              ? `${block.name} • Série ${seriesNumber}/${totalSeries}`
              : totalExercises > 1
                ? `Série ${seriesNumber}/${totalSeries} • Exercício ${exerciseNumber}/${totalExercises}`
                : `Round ${seriesNumber}/${totalSeries}`,
          durationSec: Math.max(1, Math.round(exercise.durationSec)),
          blockName: block.name,
          blockIndex,
          totalBlocks,
          seriesIndex: seriesNumber,
          totalSeries,
          exerciseIndex: exerciseNumber,
          totalExercises,
          soundEvent: 'workStart',
        });

        const hasNextExerciseInSeries = exerciseIdx < totalExercises - 1;
        if (hasNextExerciseInSeries && block.restBetweenExercisesSec > 0) {
          const nextExerciseName = exercises[exerciseIdx + 1].name;
          steps.push({
            index: steps.length,
            phase: 'exerciseRest',
            title: 'Descanso',
            subtitle: `Respire • próximo: ${nextExerciseName}`,
            durationSec: Math.max(1, Math.round(block.restBetweenExercisesSec)),
            blockName: block.name,
            blockIndex,
            totalBlocks,
            seriesIndex: seriesNumber,
            totalSeries,
            exerciseIndex: exerciseNumber,
            totalExercises,
            soundEvent: 'exerciseRestStart',
          });
        }
      });

      const isLastSeriesOfBlock = seriesIdx === totalSeries - 1;
      const isLastBlock = blockIndex === totalBlocks - 1;
      const shouldAddSeriesRest =
        block.restBetweenSeriesSec > 0 && !(isLastSeriesOfBlock && isLastBlock);

      if (shouldAddSeriesRest) {
        const restLabel = isLastSeriesOfBlock
          ? `Intervalo antes de ${routine.blocks[blockIndex + 1]?.name ?? 'próximo bloco'}`
          : `Fim da série ${seriesNumber}/${totalSeries}`;

        steps.push({
          index: steps.length,
          phase: 'seriesRest',
          title:
            totalExercises > 1 ? 'Descanso entre séries' : 'Descanso do round',
          subtitle: restLabel,
          durationSec: Math.max(1, Math.round(block.restBetweenSeriesSec)),
          blockName: block.name,
          blockIndex,
          totalBlocks,
          seriesIndex: seriesNumber,
          totalSeries,
          exerciseIndex: totalExercises,
          totalExercises,
          soundEvent: 'seriesRestStart',
        });
      }
    }
  });

  return steps;
}

export function getTimelineTotalSeconds(steps: TimelineStep[]): number {
  return steps.reduce((acc, step) => acc + step.durationSec, 0);
}

/** Formata segundos em MM:SS ou H:MM:SS quando passa de 1 hora. */
export function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

/** Gera um resumo compacto para os cards da tela de Rotinas. */
export function buildRoutineSummary(routine: Routine): string {
  if (routine.blocks.length === 0) return 'Sem blocos configurados';

  if (routine.blocks.length > 1) {
    const totalSeries = routine.blocks.reduce((sum, b) => sum + b.seriesCount, 0);
    return `${routine.blocks.length} blocos • ${totalSeries} séries no total`;
  }

  const block = routine.blocks[0];
  const exCount = block.exercises.length;
  const firstDur = block.exercises[0]?.durationSec ?? 0;
  const allSameDur = block.exercises.every((e) => e.durationSec === firstDur);

  const durLabel = allSameDur ? formatTime(firstDur) : 'tempos mistos';
  const restParts: string[] = [];

  if (exCount > 1 && block.restBetweenExercisesSec > 0) {
    restParts.push(`${block.restBetweenExercisesSec}s/exerc.`);
  }
  if (block.restBetweenSeriesSec > 0) {
    const suffix = exCount > 1 ? 's/série' : 's descanso';
    restParts.push(
      block.restBetweenSeriesSec >= 60 && block.restBetweenSeriesSec % 60 === 0
        ? `${block.restBetweenSeriesSec / 60} min descanso`
        : `${block.restBetweenSeriesSec}${suffix}`
    );
  }

  const mainPart =
    exCount > 1
      ? `${block.seriesCount} séries × ${exCount} exercícios (${durLabel})`
      : `${block.seriesCount} rounds × ${durLabel}`;

  return restParts.length > 0
    ? `${mainPart} • ${restParts.join(' • ')}`
    : mainPart;
}
