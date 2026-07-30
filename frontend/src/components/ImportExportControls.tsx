import { useCallback, useState, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { RleError } from '@/engine/rle';
import type { Dimensions } from '@/engine/types';
import type { ImportResolution, ImportResult } from '@/hooks/useGameOfLife';

import styles from './ImportExportControls.module.css';
import ui from './ui.module.css';

export interface ImportExportControlsProps {
  readonly dimensions: Dimensions;
  importRLE(input: string): ImportResult;
  exportRLE(): string;
  resolveImportConflict(resolution: ImportResolution): void;
}

/** Which dialog, if any, is open. */
type OpenDialog = 'none' | 'export' | 'import' | 'conflict';

function Dialog({
  title,
  onClose,
  closeLabel,
  children,
}: {
  title: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div
      className={styles.overlay}
      role="presentation"
      onClick={onClose}
    >
      {/* Clicks inside must not reach the overlay's dismiss handler. */}
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          <button type="button" className={ui.buttonSmall} onClick={onClose}>
            {closeLabel}
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Import and export of the whole board in RLE (frontend/spec.md §9).
 *
 * Import reads pasted text rather than a file: the design bundle's hidden file
 * input is not carried over (delta D-06).
 *
 * An oversized import does not fail and does not silently clip — it opens a
 * second dialog offering to grow the board, keep only what fits, or cancel
 * (main spec §8). That decision belongs to the user because all three are
 * reasonable and none is recoverable by undo.
 */
export function ImportExportControls({
  dimensions,
  importRLE,
  exportRLE,
  resolveImportConflict,
}: ImportExportControlsProps): ReactElement {
  const { t } = useTranslation();

  const [open, setOpen] = useState<OpenDialog>('none');
  const [exportText, setExportText] = useState('');
  const [importText, setImportText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [incoming, setIncoming] = useState<Dimensions | null>(null);

  const close = useCallback(() => {
    setOpen('none');
  }, []);

  const openExport = useCallback(() => {
    // Serialized on open rather than on render, so the text is a snapshot of
    // the board at the moment the user asked for it — and so `exportRLE`'s
    // side effect of clearing the unsaved-changes flag happens exactly once.
    setExportText(exportRLE());
    setCopied(false);
    setOpen('export');
  }, [exportRLE]);

  const openImport = useCallback(() => {
    setImportText('');
    setError(null);
    setOpen('import');
  }, []);

  const copyExport = useCallback(() => {
    void navigator.clipboard?.writeText(exportText).then(
      () => {
        setCopied(true);
      },
      () => {
        // Clipboard access can be denied. The textarea is still selectable, so
        // there is nothing to recover from — just do not claim success.
        setCopied(false);
      },
    );
  }, [exportText]);

  const runImport = useCallback(() => {
    let result: ImportResult;

    try {
      result = importRLE(importText);
    } catch (caught) {
      // The engine's own message is English, like every diagnostic in the
      // codebase. A coded error gets a translated sentence instead; anything
      // unexpected falls back to the raw message, which is still better than
      // silence.
      setError(
        caught instanceof RleError
          ? t(`importExport.rleError.${caught.code}`, caught.params)
          : caught instanceof Error
            ? caught.message
            : String(caught),
      );
      return;
    }

    if (result.conflict) {
      setIncoming(result.incomingDimensions);
      setOpen('conflict');
      return;
    }

    setOpen('none');
  }, [importRLE, importText, t]);

  const resolve = useCallback(
    (resolution: ImportResolution) => {
      resolveImportConflict(resolution);
      setIncoming(null);
      setOpen('none');
    },
    [resolveImportConflict],
  );

  return (
    <>
      <button type="button" className={ui.button} onClick={openExport}>
        {t('importExport.export')}
      </button>
      <button type="button" className={ui.button} onClick={openImport}>
        {t('importExport.import')}
      </button>

      {open === 'export' && (
        <Dialog
          title={t('importExport.exportTitle')}
          onClose={close}
          closeLabel={t('importExport.close')}
        >
          <textarea
            className={styles.textarea}
            readOnly
            value={exportText}
            aria-label={t('importExport.exportTitle')}
          />
          <p className={styles.hint}>{t('importExport.exportHint')}</p>
          <div className={styles.actions}>
            <button type="button" className={ui.button} onClick={copyExport}>
              {copied ? t('importExport.copied') : t('importExport.copy')}
            </button>
          </div>
        </Dialog>
      )}

      {open === 'import' && (
        <Dialog
          title={t('importExport.importTitle')}
          onClose={close}
          closeLabel={t('importExport.close')}
        >
          <textarea
            className={styles.textarea}
            value={importText}
            placeholder={t('importExport.importPlaceholder')}
            aria-label={t('importExport.importTitle')}
            onChange={(event) => {
              setImportText(event.target.value);
              setError(null);
            }}
          />
          <p className={styles.hint}>{t('importExport.importHint')}</p>
          {error !== null && (
            <p className={styles.error} role="alert">
              {t('importExport.importError')}: {error}
            </p>
          )}
          <div className={styles.actions}>
            <button type="button" className={ui.buttonPrimary} onClick={runImport}>
              {t('importExport.import')}
            </button>
            <button type="button" className={ui.button} onClick={close}>
              {t('importExport.cancel')}
            </button>
          </div>
        </Dialog>
      )}

      {open === 'conflict' && incoming !== null && (
        <Dialog
          title={t('importExport.conflictTitle')}
          onClose={() => {
            resolve('cancel');
          }}
          closeLabel={t('importExport.close')}
        >
          <p className={styles.hint}>
            {t('importExport.conflictBody', {
              importCols: incoming.cols,
              importRows: incoming.rows,
              boardCols: dimensions.cols,
              boardRows: dimensions.rows,
            })}
          </p>
          <div className={styles.choices}>
            <button
              type="button"
              className={ui.buttonPrimary}
              onClick={() => {
                resolve('resize');
              }}
            >
              {t('importExport.conflictResize')}
            </button>
            <button
              type="button"
              className={ui.button}
              onClick={() => {
                resolve('crop');
              }}
            >
              {t('importExport.conflictCrop')}
            </button>
            <button
              type="button"
              className={ui.button}
              onClick={() => {
                resolve('cancel');
              }}
            >
              {t('importExport.conflictCancel')}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
