import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import { PATTERN_CATEGORIES, type Pattern, type PatternCategory } from '@/data/patternSchema';
import { parseRLE } from '@/engine/rle';

import styles from './PatternCatalog.module.css';
import ui from './ui.module.css';

/** MIME type carrying a dragged pattern's id (frontend/spec.md §5.1). */
const DRAG_PAYLOAD_TYPE = 'text/plain';

/** Gap between thumbnail cells, as a fraction of a cell. */
const THUMBNAIL_CELL_INSET = 0.12;

export interface PatternCatalogProps {
  readonly catalog: Readonly<Record<PatternCategory, readonly Pattern[]>>;
  readonly selectedPatternId: string | null;
  onSelect(id: string | null): void;
}

/**
 * A miniature of the pattern.
 *
 * Drawn as an SVG with a `viewBox` of the pattern's own dimensions, so it
 * scales to whatever space the card gives it. The design bundle used a CSS grid
 * of fixed 5px cells, which is fine for a 3x3 glider and overflows the sidebar
 * for the 36-wide Gosper gun — the visual result is the same, the sizing is not.
 */
function PatternThumbnail({ pattern }: { pattern: Pattern }): ReactElement {
  const cells = useMemo(() => [...parseRLE(pattern.rle).cells], [pattern.rle]);

  return (
    <svg
      className={styles.thumbnail}
      viewBox={`0 0 ${pattern.width} ${pattern.height}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      {cells.map((key) => {
        const [row, col] = key.split(',').map(Number);
        return (
          <rect
            key={key}
            x={(col ?? 0) + THUMBNAIL_CELL_INSET}
            y={(row ?? 0) + THUMBNAIL_CELL_INSET}
            width={1 - THUMBNAIL_CELL_INSET * 2}
            height={1 - THUMBNAIL_CELL_INSET * 2}
            rx={THUMBNAIL_CELL_INSET}
          />
        );
      })}
    </svg>
  );
}

/**
 * The pattern catalog (frontend/spec.md §5.1).
 *
 * It reports a selection and exposes a drag payload. It never inserts anything
 * — that is the board's job — which is what keeps it free of board state.
 *
 * Where it sits is the composition root's decision: a sidebar on desktop, a
 * bottom drawer on mobile. This component renders the list either way, and
 * carries no chrome of its own.
 */
export function PatternCatalog({
  catalog,
  selectedPatternId,
  onSelect,
}: PatternCatalogProps): ReactElement {
  const { t } = useTranslation();

  return (
    <div className={styles.catalog}>
      {PATTERN_CATEGORIES.map((category) => {
        // Category ids double as their i18n keys, so there is no lookup table
        // between spellings for a future category to fall through.
        const label = t(`catalog.${category}`);

        return (
          <div key={category} role="group" aria-label={label} className={styles.category}>
            <h2 className={ui.groupHeading}>{label}</h2>

            <div className={styles.cards}>
              {catalog[category].map((pattern) => {
                const selected = selectedPatternId === pattern.id;

                return (
                  <button
                    key={pattern.id}
                    type="button"
                    className={`${styles.card} ${selected ? styles.cardSelected : ''}`}
                    draggable
                    aria-pressed={selected}
                    onClick={() => {
                      // Clicking the selected card again clears the selection,
                      // so a mis-click is undone by repeating it.
                      onSelect(selected ? null : pattern.id);
                    }}
                    onDragStart={(event) => {
                      // The payload is the id alone; the board resolves it
                      // against the catalog it already receives as a prop.
                      event.dataTransfer.setData(DRAG_PAYLOAD_TYPE, pattern.id);
                    }}
                  >
                    <span className={styles.cardName}>{t(`patterns.${pattern.id}.name`)}</span>
                    <PatternThumbnail pattern={pattern} />
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
