import { useEffect, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import { MAX_BOARD_SIZE, MIN_BOARD_SIZE } from '@/config/constants';
import type { Dimensions } from '@/engine/types';
import type { ResizeOutcome } from '@/hooks/useGameOfLife';

import styles from './BoardSizeControls.module.css';
import ui from './ui.module.css';

export interface BoardSizeControlsProps {
  readonly dimensions: Dimensions;
  resize(rows: number, cols: number): ResizeOutcome;
}

function isInRange(value: string): boolean {
  const parsed = Number(value);
  return (
    value.trim() !== '' &&
    Number.isInteger(parsed) &&
    parsed >= MIN_BOARD_SIZE &&
    parsed <= MAX_BOARD_SIZE
  );
}

/**
 * Row and column inputs (frontend/spec.md §10).
 *
 * The fields are draft values, applied only on Apply — resizing on every
 * keystroke would rebuild the board while the user is still typing "1", "10",
 * "100".
 *
 * The client-side range check exists for immediate feedback only. The hook
 * validates again as the source of truth, since an `input` attribute is
 * trivially bypassed and says nothing about a programmatic call.
 */
export function BoardSizeControls({ dimensions, resize }: BoardSizeControlsProps): ReactElement {
  const { t } = useTranslation();

  const [width, setWidth] = useState(String(dimensions.cols));
  const [height, setHeight] = useState(String(dimensions.rows));

  // The board can be resized from elsewhere — growing it to fit an oversized
  // import — and the fields would otherwise keep showing the old size.
  useEffect(() => {
    setWidth(String(dimensions.cols));
    setHeight(String(dimensions.rows));
  }, [dimensions]);

  const widthValid = isInRange(width);
  const heightValid = isInRange(height);

  const apply = (): void => {
    if (!widthValid || !heightValid) return;
    resize(Number(height), Number(width));
  };

  return (
    <div className={styles.controls}>
      <span className={ui.fieldLabel}>{t('board.width')}</span>
      <input
        type="number"
        className={`${ui.input} ${widthValid ? '' : ui.inputInvalid}`}
        value={width}
        min={MIN_BOARD_SIZE}
        max={MAX_BOARD_SIZE}
        aria-label={t('board.widthLabel')}
        aria-invalid={!widthValid}
        onChange={(event) => {
          setWidth(event.target.value);
        }}
      />

      <span className={ui.fieldLabel}>{t('board.height')}</span>
      <input
        type="number"
        className={`${ui.input} ${heightValid ? '' : ui.inputInvalid}`}
        value={height}
        min={MIN_BOARD_SIZE}
        max={MAX_BOARD_SIZE}
        aria-label={t('board.heightLabel')}
        aria-invalid={!heightValid}
        onChange={(event) => {
          setHeight(event.target.value);
        }}
      />

      <button
        type="button"
        className={ui.buttonSmall}
        onClick={apply}
        disabled={!widthValid || !heightValid}
      >
        {t('board.apply')}
      </button>
    </div>
  );
}
