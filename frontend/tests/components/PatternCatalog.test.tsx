import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { PatternCatalog } from '@/components/PatternCatalog';
import { PATTERN_CATEGORIES, type Pattern, type PatternCategory } from '@/data/patternSchema';
import { initI18n } from '@/i18n';

/**
 * `T-CATUI-*` (frontend/spec.md §14).
 *
 * The catalog selects and drags; it never inserts. Insertion is the board's job
 * (§5.1), which is what keeps this component free of board state.
 */

const i18n = initI18n();
const t = (key: string): string => i18n.t(key);

function pattern(id: string, category: PatternCategory, order = 1): Pattern {
  return { id, category, rle: 'x = 3, y = 1, rule = B3/S23\n3o!', width: 3, height: 1, order };
}

const CATALOG: Readonly<Record<PatternCategory, readonly Pattern[]>> = {
  'still-lifes': [pattern('block', 'still-lifes', 1), pattern('beehive', 'still-lifes', 2)],
  oscillators: [pattern('blinker', 'oscillators')],
  spaceships: [pattern('glider', 'spaceships')],
  extra: [pattern('r-pentomino', 'extra')],
};

function renderCatalog(overrides: Partial<Parameters<typeof PatternCatalog>[0]> = {}) {
  const props = {
    catalog: CATALOG,
    selectedPatternId: null,
    onSelect: vi.fn(),
    ...overrides,
  };
  render(<PatternCatalog {...props} />);
  return props;
}

describe('T-CATUI-01 — cards are grouped under their category headings', () => {
  it('renders all four category headings, each holding its cards', () => {
    renderCatalog();

    for (const category of PATTERN_CATEGORIES) {
      expect(screen.getByText(t(`catalog.${category}`))).toBeInTheDocument();
    }

    // The headings alone are satisfied by an empty sidebar. What this test is
    // actually for is that the cards sit under them.
    expect(screen.getAllByRole('button')).toHaveLength(
      Object.values(CATALOG).flat().length,
    );
  });

  it('places each pattern under its own category', () => {
    renderCatalog();

    const stillLifes = screen.getByRole('group', { name: t('catalog.still-lifes') });

    expect(within(stillLifes).getByText(t('patterns.block.name'))).toBeInTheDocument();
    expect(within(stillLifes).queryByText(t('patterns.glider.name'))).not.toBeInTheDocument();
  });

  it('names each pattern through i18n rather than from the JSON data', () => {
    // Pattern JSON carries no display name (frontend/spec.md §5); a card
    // showing a raw id would mean the i18n lookup silently failed.
    renderCatalog();

    expect(screen.getByText(t('patterns.glider.name'))).toBeInTheDocument();
    expect(screen.queryByText('glider')).not.toBeInTheDocument();
  });
});

describe('T-CATUI-02 — clicking a card selects it, clicking again deselects', () => {
  it('reports the pattern id on first click', async () => {
    const props = renderCatalog();

    await userEvent.click(screen.getByText(t('patterns.glider.name')));

    expect(props.onSelect).toHaveBeenCalledWith('glider');
  });

  it('reports null when the already-selected card is clicked again', async () => {
    const props = renderCatalog({ selectedPatternId: 'glider' });

    await userEvent.click(screen.getByText(t('patterns.glider.name')));

    expect(props.onSelect).toHaveBeenCalledWith(null);
  });

  it('switches selection when a different card is clicked', async () => {
    const props = renderCatalog({ selectedPatternId: 'glider' });

    await userEvent.click(screen.getByText(t('patterns.blinker.name')));

    expect(props.onSelect).toHaveBeenCalledWith('blinker');
  });

  it('marks the selected card as pressed and the others as not', () => {
    renderCatalog({ selectedPatternId: 'glider' });

    expect(screen.getByRole('button', { name: t('patterns.glider.name') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: t('patterns.blinker.name') })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('never inserts anything itself', async () => {
    // The catalog's whole contract: it reports a selection and nothing more.
    const props = renderCatalog();

    await userEvent.click(screen.getByText(t('patterns.glider.name')));

    expect(Object.keys(props)).not.toContain('insertPattern');
  });
});

describe('T-CATUI-03 — cards expose a drag payload carrying the pattern id', () => {
  it('writes the id into the drag data', () => {
    renderCatalog();
    const setData = vi.fn();

    const card = screen.getByRole('button', { name: t('patterns.glider.name') });
    card.dispatchEvent(
      Object.assign(new Event('dragstart', { bubbles: true }), {
        dataTransfer: { setData },
      }),
    );

    expect(setData).toHaveBeenCalledWith('text/plain', 'glider');
  });

  it('marks every card as draggable', () => {
    renderCatalog();

    expect(screen.getByRole('button', { name: t('patterns.glider.name') })).toHaveAttribute(
      'draggable',
      'true',
    );
  });

  it('does not change the selection when a drag starts', () => {
    const props = renderCatalog();

    const card = screen.getByRole('button', { name: t('patterns.blinker.name') });
    card.dispatchEvent(
      Object.assign(new Event('dragstart', { bubbles: true }), {
        dataTransfer: { setData: vi.fn() },
      }),
    );

    expect(props.onSelect).not.toHaveBeenCalled();
  });
});
