import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';

import { MOBILE_BREAKPOINT_PX, SPEED_PRESETS, SUPPORTED_LANGUAGES } from '@/config/constants';
import { patternCatalog, patternsById } from '@/data/patternCatalog';
import type { Diff } from '@/engine/types';
import { useGameOfLife } from '@/hooks/useGameOfLife';
import { initI18n } from '@/i18n';

import { Board } from './Board';
import { BoardSizeControls } from './BoardSizeControls';
import { ControlPanel } from './ControlPanel';
import styles from './GameOfLifeApp.module.css';
import { ImportExportControls } from './ImportExportControls';
import { PatternCatalog } from './PatternCatalog';
import ui from './ui.module.css';

const i18n = initI18n();

/** Which bottom drawer is open on mobile. */
type OpenDrawer = 'none' | 'patterns' | 'options';

/**
 * Tracks the mobile breakpoint.
 *
 * A media query rather than a `resize` listener reading `innerWidth`, as the
 * design prototype did: `matchMedia` fires only when the breakpoint is actually
 * crossed, instead of on every pixel of a window drag.
 *
 * The layout genuinely differs in structure below the breakpoint — the controls
 * move into drawers — so this cannot be CSS alone.
 */
function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT_PX - 1}px)`);
    setIsMobile(query.matches);

    const onChange = (event: MediaQueryListEvent): void => {
      setIsMobile(event.matches);
    };
    query.addEventListener('change', onChange);

    return () => {
      query.removeEventListener('change', onChange);
    };
  }, []);

  return isMobile;
}

function Drawer({
  title,
  onClose,
  closeLabel,
  dismissLabel,
  children,
}: {
  title: string;
  onClose: () => void;
  closeLabel: string;
  dismissLabel: string;
  children: ReactNode;
}): ReactElement {
  return (
    <>
      {/* A button, not a div: dismissing the drawer must be reachable without
          a pointer. */}
      <button
        type="button"
        className={styles.scrim}
        aria-label={dismissLabel}
        onClick={onClose}
      />
      <div className={styles.drawer} role="dialog" aria-modal="true" aria-label={title}>
        <div className={styles.drawerHeader}>
          <h2 className={styles.drawerTitle}>{title}</h2>
          <button type="button" className={ui.buttonSmall} onClick={onClose}>
            {closeLabel}
          </button>
        </div>
        {children}
      </div>
    </>
  );
}

/**
 * The app's chrome and layout.
 *
 * `useGameOfLife()` is called here, exactly once, and its state and actions are
 * passed down as props (frontend/spec.md §8) — no other component calls it.
 */
function AppShell(): ReactElement {
  const { t, i18n: instance } = useTranslation();
  const game = useGameOfLife();
  const isMobile = useIsMobile();

  const [drawer, setDrawer] = useState<OpenDrawer>('none');
  const closeDrawer = useCallback(() => {
    setDrawer('none');
  }, []);

  /**
   * The pattern armed for click-to-place.
   *
   * Lives here rather than in the hook: it is a UI selection, not board state,
   * and the hook is deliberately free of anything the board does not contain.
   */
  const [selectedPatternId, setSelectedPatternId] = useState<string | null>(null);

  const clearSelection = useCallback(() => {
    setSelectedPatternId(null);
  }, []);

  const selectPattern = useCallback((id: string | null) => {
    setSelectedPatternId(id);
    // On mobile the catalog covers the board, so a selection is useless until
    // the drawer is out of the way. Selecting closes it, and the next tap
    // places the pattern.
    setDrawer('none');
  }, []);

  const selectedPattern =
    selectedPatternId === null ? null : (patternsById.get(selectedPatternId) ?? null);

  /**
   * The most recent generation's changes, on its way to the canvas.
   *
   * `step` can be triggered from the control panel or by autoplay, and neither
   * owns a canvas — so the diff it returns is routed through here to `Board`
   * (frontend/spec.md §8.2).
   */
  const [pendingDiff, setPendingDiff] = useState<Diff | null>(null);

  const runStep = useCallback(() => {
    setPendingDiff(game.step());
  }, [game]);

  /**
   * Autoplay. Re-created when the speed changes, which is why `speed` is a
   * dependency — changing speed mid-run must take effect without touching the
   * board.
   */
  useEffect(() => {
    if (!game.playing) return;

    const interval = window.setInterval(runStep, SPEED_PRESETS[game.speed]);
    return () => {
      window.clearInterval(interval);
    };
  }, [game.playing, game.speed, runStep]);

  /**
   * Warns before leaving with work that was never exported (main spec §12,
   * frontend/spec.md §12).
   *
   * Board state is ephemeral by design — no localStorage, no backend — so a
   * reload discards everything. This is the only thing standing between a
   * stray Ctrl+R and an hour of drawing.
   *
   * The listener is registered **only while there is something to lose**, not
   * registered permanently and made conditional inside. Some browsers treat any
   * registered handler as a reason to prompt, which would warn on a board the
   * user never touched.
   */
  useEffect(() => {
    if (!game.hasUnexportedChanges) return;

    const warn = (event: BeforeUnloadEvent): void => {
      // `preventDefault()` alone is the current way to request the prompt. The
      // old `returnValue = ''` companion is deprecated and only matters for
      // browsers older than this project's own toolchain, so it is left out.
      //
      // The wording is the browser's own and cannot be set, which is why this
      // is the one user-facing message that needs no translation.
      event.preventDefault();
    };

    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [game.hasUnexportedChanges]);

  /**
   * Keeps the document in step with the selected language.
   *
   * A static build cannot pre-render either of these per language, and both are
   * user-facing: `lang` is what a screen reader picks its pronunciation from,
   * and the title is what the browser tab and a bookmark show. Leaving them at
   * their build-time values would make the switch cosmetic.
   *
   * The choice itself is deliberately not persisted (frontend/spec.md §11) —
   * every reload starts in the default language, like the rest of the app's
   * state.
   */
  useEffect(() => {
    document.documentElement.lang = instance.language;
    document.title = t('app.title');
  }, [instance.language, t]);

  const languageSwitch = (
    <div className={ui.segmented} role="group" aria-label={t('language.label')}>
      {SUPPORTED_LANGUAGES.map((language) => (
        <button
          key={language}
          type="button"
          className={`${ui.segment} ${instance.language === language ? ui.segmentActive : ''}`}
          aria-pressed={instance.language === language}
          onClick={() => {
            void instance.changeLanguage(language);
          }}
        >
          {language.toUpperCase()}
        </button>
      ))}
    </div>
  );

  const importExport = (
    <ImportExportControls
      dimensions={game.dimensions}
      importRLE={game.importRLE}
      exportRLE={game.exportRLE}
      resolveImportConflict={game.resolveImportConflict}
    />
  );

  const controlPanel = (showTransport: boolean): ReactElement => (
    <ControlPanel
      showTransport={showTransport}
      generation={game.generation}
      population={game.population}
      playing={game.playing}
      speed={game.speed}
      gridVisible={game.gridVisible}
      play={game.play}
      pause={game.pause}
      step={runStep}
      setSpeed={game.setSpeed}
      toggleGrid={game.toggleGrid}
      clearBoard={game.clearBoard}
      randomFill={game.randomFill}
    />
  );

  const catalog = (
    <PatternCatalog
      catalog={patternCatalog}
      selectedPatternId={selectedPatternId}
      onSelect={selectPattern}
    />
  );

  const board = (
    <Board
      dimensions={game.dimensions}
      cells={game.cells}
      boardVersion={game.boardVersion}
      diff={pendingDiff}
      gridVisible={game.gridVisible}
      selectedPattern={selectedPattern}
      patternsById={patternsById}
      toggleCell={game.toggleCell}
      insertPattern={game.insertPattern}
      onSelectionConsumed={clearSelection}
    />
  );

  if (isMobile) {
    return (
      <div className={styles.app}>
        <div className={styles.mobileBar}>
          <div className={ui.readout}>
            {t('controls.generationShort')}
            <span className={ui.readoutValue}>{game.generation}</span>
          </div>
          <div className={ui.readout}>
            {t('controls.populationShort')}
            <span className={ui.readoutValue}>{game.population}</span>
          </div>

          <button
            type="button"
            className={ui.buttonPrimary}
            onClick={game.playing ? game.pause : game.play}
          >
            {game.playing ? t('controls.pause') : t('controls.play')}
          </button>
          <button
            type="button"
            className={ui.buttonSmall}
            onClick={runStep}
            disabled={game.playing}
          >
            {t('controls.step')}
          </button>

          <div className={styles.mobileBarSpacer}>
            <button
              type="button"
              className={ui.buttonSmall}
              onClick={() => {
                setDrawer('patterns');
              }}
            >
              {t('mobile.patterns')}
            </button>
            <button
              type="button"
              className={ui.buttonSmall}
              onClick={() => {
                setDrawer('options');
              }}
            >
              {t('mobile.options')}
            </button>
          </div>
        </div>

        {board}

        {drawer === 'patterns' && (
          <Drawer
            title={t('catalog.title')}
            onClose={closeDrawer}
            closeLabel={t('mobile.close')}
            dismissLabel={t('mobile.dismiss')}
          >
            {catalog}
          </Drawer>
        )}

        {drawer === 'options' && (
          <Drawer
            title={t('mobile.options')}
            onClose={closeDrawer}
            closeLabel={t('mobile.close')}
            dismissLabel={t('mobile.dismiss')}
          >
            {controlPanel(false)}

            <div className={styles.drawerSection}>
              <span className={styles.drawerSectionLabel}>{t('board.size')}</span>
              <BoardSizeControls dimensions={game.dimensions} resize={game.resize} />
            </div>

            <div className={styles.drawerSection}>
              <span className={styles.drawerSectionLabel}>{t('language.label')}</span>
              {languageSwitch}
            </div>

            <div className={styles.drawerActions}>{importExport}</div>
          </Drawer>
        )}
      </div>
    );
  }

  return (
    <div className={styles.app}>
      <header className={styles.topBar}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{t('app.title')}</h1>

          <div className={styles.titleActions}>
            {languageSwitch}
            {importExport}
          </div>
        </div>

        {controlPanel(true)}
        <BoardSizeControls dimensions={game.dimensions} resize={game.resize} />
      </header>

      <div className={styles.body}>
        <aside className={styles.sidebar} aria-label={t('catalog.title')}>
          {catalog}
        </aside>
        {board}
      </div>
    </div>
  );
}

/**
 * The single React island the page mounts (frontend/spec.md §8).
 *
 * The i18n provider wraps the whole tree here rather than per component, so
 * every component below shares one instance and one language.
 */
export default function GameOfLifeApp(): ReactElement {
  return (
    <I18nextProvider i18n={i18n}>
      <AppShell />
    </I18nextProvider>
  );
}
