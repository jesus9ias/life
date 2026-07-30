import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import type { SpeedPreset } from '@/engine/types';

import styles from './ControlPanel.module.css';
import ui from './ui.module.css';

/**
 * The three speeds, in display order, each with the key for its label.
 *
 * Written out rather than derived from the preset name, so a label is never
 * assembled from a string fragment that no locale file mentions.
 */
const SPEED_OPTIONS: ReadonlyArray<{ readonly preset: SpeedPreset; readonly labelKey: string }> = [
  { preset: 'slow', labelKey: 'controls.speedSlow' },
  { preset: 'medium', labelKey: 'controls.speedMedium' },
  { preset: 'fast', labelKey: 'controls.speedFast' },
];

export interface ControlPanelProps {
  readonly generation: number;
  readonly population: number;
  readonly playing: boolean;
  readonly speed: SpeedPreset;
  readonly gridVisible: boolean;
  /**
   * Whether to render the counters and the play/step controls.
   *
   * False in the mobile options drawer, where those already sit in the top bar
   * — a second copy behind a tap would be redundant, and the design bundle's
   * drawer does not carry them.
   */
  readonly showTransport?: boolean;
  play(): void;
  pause(): void;
  step(): void;
  setSpeed(preset: SpeedPreset): void;
  toggleGrid(): void;
  clearBoard(): void;
  randomFill(): void;
}

/**
 * Simulation transport, speed, grid visibility, and the two board-seeding
 * actions (frontend/spec.md §8 and §8.1).
 *
 * Entirely prop-driven: it never calls `useGameOfLife` itself, which is what
 * lets it be tested against plain mocks with no hook, no canvas and no board.
 *
 * It also does not own the autoplay timer. `step` returns a diff that has to
 * reach the canvas, and this component has no canvas — so the interval lives in
 * the composition root, which does.
 */
export function ControlPanel({
  generation,
  population,
  playing,
  speed,
  gridVisible,
  showTransport = true,
  play,
  pause,
  step,
  setSpeed,
  toggleGrid,
  clearBoard,
  randomFill,
}: ControlPanelProps): ReactElement {
  const { t } = useTranslation();

  return (
    <div className={styles.panel}>
      {showTransport && (
        <>
          <div className={styles.readouts}>
            <div className={ui.readout}>
              {t('controls.generation')}
              <span className={ui.readoutValue}>{generation}</span>
            </div>
            <div className={ui.readout}>
              {t('controls.population')}
              <span className={ui.readoutValue}>{population}</span>
            </div>
          </div>

          <div className={styles.transport}>
            <button type="button" className={ui.buttonPrimary} onClick={playing ? pause : play}>
              {playing ? t('controls.pause') : t('controls.play')}
            </button>

            {/* Stepping while the simulation is already advancing would race
                the timer, so the control is disabled rather than ignored. */}
            <button type="button" className={ui.button} onClick={step} disabled={playing}>
              {t('controls.step')}
            </button>
          </div>
        </>
      )}

      <div className={ui.segmented} role="group" aria-label={t('controls.speed')}>
        {SPEED_OPTIONS.map(({ preset, labelKey }) => (
          <button
            key={preset}
            type="button"
            className={`${ui.segment} ${speed === preset ? ui.segmentActive : ''}`}
            aria-pressed={speed === preset}
            onClick={() => {
              // Changing speed never pauses: the interval is re-created at the
              // new rate, leaving generation and board untouched.
              setSpeed(preset);
            }}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>

      <button type="button" className={ui.button} onClick={toggleGrid}>
        {gridVisible ? t('controls.hideGrid') : t('controls.showGrid')}
      </button>

      {/* No confirmation on Clear: it is undone by drawing again, and the
          unsaved-changes warning already guards the genuinely lossy case. */}
      <button type="button" className={ui.buttonSmall} onClick={clearBoard}>
        {t('controls.clear')}
      </button>
      <button type="button" className={ui.buttonSmall} onClick={randomFill}>
        {t('controls.random')}
      </button>
    </div>
  );
}
