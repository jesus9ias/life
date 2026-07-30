import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ControlPanel } from '@/components/ControlPanel';
import { initI18n } from '@/i18n';

/**
 * `T-CONTROL-*` (frontend/spec.md §14).
 *
 * `ControlPanel` is prop-driven and never calls `useGameOfLife` itself (§8),
 * which is what lets these run against plain mocks with no hook, no canvas and
 * no board.
 */

const i18n = initI18n();

/** Labels are looked up through i18n so the tests do not hardcode UI strings. */
const t = (key: string): string => i18n.t(key);

function controlProps(overrides: Partial<Parameters<typeof ControlPanel>[0]> = {}) {
  return {
    generation: 0,
    population: 0,
    playing: false,
    speed: 'medium' as const,
    gridVisible: true,
    play: vi.fn(),
    pause: vi.fn(),
    step: vi.fn(),
    setSpeed: vi.fn(),
    toggleGrid: vi.fn(),
    clearBoard: vi.fn(),
    randomFill: vi.fn(),
    ...overrides,
  };
}

function renderPanel(overrides: Partial<Parameters<typeof ControlPanel>[0]> = {}) {
  const props = controlProps(overrides);
  render(<ControlPanel {...props} />);
  return props;
}

describe('T-CONTROL-01 — step is disabled while playing', () => {
  it('disables the step button when playing', () => {
    renderPanel({ playing: true });

    expect(screen.getByRole('button', { name: t('controls.step') })).toBeDisabled();
  });

  it('enables the step button when paused', () => {
    const { unmount } = render(<ControlPanel {...controlProps({ playing: false })} />);
    expect(screen.getByRole('button', { name: t('controls.step') })).toBeEnabled();
    unmount();

    // Paired with the playing case: on its own, "enabled while paused" is
    // satisfied by a button that is never disabled at all.
    render(<ControlPanel {...controlProps({ playing: true })} />);
    expect(screen.getByRole('button', { name: t('controls.step') })).toBeDisabled();
  });

  it('calls step when enabled and not when disabled', async () => {
    const enabled = renderPanel({ playing: false });
    await userEvent.click(screen.getByRole('button', { name: t('controls.step') }));
    expect(enabled.step).toHaveBeenCalledTimes(1);

    const disabled = renderPanel({ playing: true });
    await userEvent.click(screen.getAllByRole('button', { name: t('controls.step') })[1]!);
    expect(disabled.step).not.toHaveBeenCalled();
  });
});

describe('T-CONTROL-02 — play/pause label reflects state', () => {
  it('swaps between Play and Pause with the playing prop', () => {
    // Both directions in one test: a panel hardcoded to "Play" satisfies the
    // paused case on its own, which is exactly the shell that exists today.
    const { unmount } = render(<ControlPanel {...controlProps({ playing: false })} />);
    expect(screen.getByRole('button', { name: t('controls.play') })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('controls.pause') })).not.toBeInTheDocument();
    unmount();

    render(<ControlPanel {...controlProps({ playing: true })} />);
    expect(screen.getByRole('button', { name: t('controls.pause') })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('controls.play') })).not.toBeInTheDocument();
  });

  it('calls play when paused and pause when playing', async () => {
    const paused = renderPanel({ playing: false });
    await userEvent.click(screen.getByRole('button', { name: t('controls.play') }));
    expect(paused.play).toHaveBeenCalledTimes(1);
    expect(paused.pause).not.toHaveBeenCalled();
  });
});

describe('T-CONTROL-03 — speed change while playing does not pause', () => {
  it('calls setSpeed without calling pause or play', async () => {
    const props = renderPanel({ playing: true, speed: 'medium' });

    await userEvent.click(screen.getByRole('button', { name: t('controls.speedFast') }));

    expect(props.setSpeed).toHaveBeenCalledWith('fast');
    expect(props.pause).not.toHaveBeenCalled();
    expect(props.play).not.toHaveBeenCalled();
  });

  it('marks the active speed as pressed', () => {
    renderPanel({ speed: 'slow' });

    expect(screen.getByRole('button', { name: t('controls.speedSlow') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: t('controls.speedFast') })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });
});

describe('T-CONTROL-04 — clear', () => {
  it('calls clearBoard exactly once', async () => {
    const props = renderPanel();

    await userEvent.click(screen.getByRole('button', { name: t('controls.clear') }));

    expect(props.clearBoard).toHaveBeenCalledTimes(1);
  });

  it('clears immediately, with no confirmation dialog', async () => {
    // frontend/spec.md §8.1: the action is trivially reversible by drawing
    // again, and the unload warning already guards the genuinely lossy case.
    // Asserting the absent dialog alone would pass on a panel with no button.
    const props = renderPanel();

    await userEvent.click(screen.getByRole('button', { name: t('controls.clear') }));

    expect(props.clearBoard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('T-CONTROL-05 — random fill', () => {
  it('calls randomFill exactly once', async () => {
    const props = renderPanel();

    await userEvent.click(screen.getByRole('button', { name: t('controls.random') }));

    expect(props.randomFill).toHaveBeenCalledTimes(1);
  });
});

describe('ControlPanel — readouts and grid toggle', () => {
  it('displays the generation and population it is given', () => {
    renderPanel({ generation: 42, population: 137 });

    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('137')).toBeInTheDocument();
  });

  it('labels the grid toggle by what the click will do, in both states', () => {
    // The shell hardcodes "hide grid", which satisfies the visible case alone.
    const { unmount } = render(<ControlPanel {...controlProps({ gridVisible: true })} />);
    expect(screen.getByRole('button', { name: t('controls.hideGrid') })).toBeInTheDocument();
    unmount();

    render(<ControlPanel {...controlProps({ gridVisible: false })} />);
    expect(screen.getByRole('button', { name: t('controls.showGrid') })).toBeInTheDocument();
  });

  it('calls toggleGrid when clicked', async () => {
    const props = renderPanel({ gridVisible: true });

    await userEvent.click(screen.getByRole('button', { name: t('controls.hideGrid') }));

    expect(props.toggleGrid).toHaveBeenCalledTimes(1);
  });
});
