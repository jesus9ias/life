/**
 * RLE (Run Length Encoded) parsing and serialization — the LifeWiki standard
 * format (main spec §10, frontend/spec.md §4).
 *
 * Implemented here rather than taken from a library, so its failure modes are
 * ours to define and test. It is used both for catalog patterns at authoring
 * time and for whole-board import/export at runtime.
 *
 * Note the axis convention, which is the easiest thing to get backwards: the
 * header's `x` is the **width** (columns) and `y` is the **height** (rows).
 *
 * This module deliberately imports nothing from `simulation.ts`. Stages 3 and 4
 * are specified as independent (frontend/spec.md §15), so the one-line cell key
 * is built locally rather than coupling the two.
 */
import type { CellKey, CellSet } from './types';

/** The only rule this project implements (main spec §2). */
const SUPPORTED_RULE = 'b3/s23';

/** Emitted in every serialized header. */
const RULE_HEADER = 'B3/S23';

const DEAD_CELL = 'b';
const LIVE_CELL = 'o';
const END_OF_ROW = '$';
const END_OF_PATTERN = '!';

/**
 * What went wrong, as a stable identifier.
 *
 * The `Error` message stays English, like every other diagnostic in the
 * codebase. The code is what lets the UI show a translated sentence instead of
 * putting an engine string in front of a user who did not choose English
 * (main spec §13).
 */
export type RleErrorCode =
  | 'empty'
  | 'no-header'
  | 'missing-width'
  | 'missing-height'
  | 'invalid-width'
  | 'invalid-height'
  | 'unsupported-rule'
  | 'width-overrun'
  | 'height-overrun'
  | 'unexpected-character';

export class RleError extends Error {
  public override readonly name = 'RleError';

  constructor(
    public readonly code: RleErrorCode,
    message: string,
    /** Values the translated message interpolates. */
    public readonly params: Readonly<Record<string, string | number>> = {},
  ) {
    super(message);
  }
}

export interface ParsedRLE {
  /** Board height, the header's `y`. */
  readonly rows: number;
  /** Board width, the header's `x`. */
  readonly cols: number;
  readonly cells: CellSet;
}

function toKey(row: number, col: number): CellKey {
  return `${row},${col}`;
}

/** Reads a `name = value` field out of a header line, if present. */
function readHeaderField(header: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|[,\\s])${name}\\s*=\\s*([^,\\s]+)`, 'i').exec(header);
  return match?.[1];
}

function readDimension(
  header: string,
  name: string,
  description: string,
  missingCode: RleErrorCode,
  invalidCode: RleErrorCode,
): number {
  const raw = readHeaderField(header, name);

  if (raw === undefined) {
    throw new RleError(missingCode, `RLE header is missing the "${name}" (${description}) field.`);
  }

  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new RleError(
      invalidCode,
      `RLE header has an invalid "${name}" (${description}) value: "${raw}". Expected a non-negative integer.`,
      { value: raw },
    );
  }

  return value;
}

/**
 * Splits input into its header line and its body.
 *
 * `#`-prefixed lines are metadata (`#N` name, `#O` author, and so on) and carry
 * nothing this parser needs, so they are dropped before anything else looks at
 * the text.
 */
function splitInput(input: string): { header: string; body: string } {
  const lines = input
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  const [header, ...rest] = lines;

  if (header === undefined) {
    throw new RleError('empty', 'RLE input is empty.');
  }

  // The header is the only line carrying `=`. Without one, the input is a bare
  // body, which cannot be placed without knowing its declared dimensions.
  if (!header.includes('=')) {
    throw new RleError(
      'no-header',
      'RLE input has no header line (expected "x = ..., y = ...").',
    );
  }

  return { header, body: rest.join('') };
}

function assertSupportedRule(header: string): void {
  const rule = readHeaderField(header, 'rule');

  // The rule field is optional in the format; its absence means Conway.
  if (rule === undefined) return;

  if (rule.toLowerCase() !== SUPPORTED_RULE) {
    throw new RleError(
      'unsupported-rule',
      `Unsupported rule "${rule}". This simulator implements only Conway's ${RULE_HEADER}.`,
      { rule, supported: RULE_HEADER },
    );
  }
}

/**
 * Parses an RLE string into a board.
 *
 * A rejected parse is **total**: the error is thrown before any cell reaches
 * the caller, so a failed import cannot leave a half-loaded board behind.
 */
export function parseRLE(input: string): ParsedRLE {
  const { header, body } = splitInput(input);

  const cols = readDimension(header, 'x', 'width', 'missing-width', 'invalid-width');
  const rows = readDimension(header, 'y', 'height', 'missing-height', 'invalid-height');
  assertSupportedRule(header);

  const cells: CellSet = new Set();
  let row = 0;
  let col = 0;
  let runLength = '';

  for (const character of body) {
    if (character >= '0' && character <= '9') {
      runLength += character;
      continue;
    }

    // An absent count means one, which is why runs of length one are written
    // bare rather than as "1o".
    const count = runLength === '' ? 1 : Number(runLength);
    runLength = '';

    switch (character) {
      case DEAD_CELL:
        col += count;
        if (col > cols) {
          throw new RleError(
            'width-overrun',
            `RLE body overruns the declared width of ${cols} on row ${row}.`,
            { width: cols, row },
          );
        }
        break;

      case LIVE_CELL:
        if (row >= rows) {
          throw new RleError(
            'height-overrun',
            `RLE body declares ${rows} row(s) but places a cell on row ${row}.`,
            { height: rows, row },
          );
        }
        if (col + count > cols) {
          throw new RleError(
            'width-overrun',
            `RLE body overruns the declared width of ${cols} on row ${row}.`,
            { width: cols, row },
          );
        }
        for (let i = 0; i < count; i += 1) {
          cells.add(toKey(row, col));
          col += 1;
        }
        break;

      case END_OF_ROW:
        // A run here skips several rows at once: "2$" means two line breaks.
        // Treating it as one would shift every subsequent row upward.
        row += count;
        col = 0;
        break;

      case END_OF_PATTERN:
        return { rows, cols, cells };

      default:
        if (/\s/.test(character)) break;
        throw new RleError(
          'unexpected-character',
          `RLE body contains an unexpected character: "${character}".`,
          { character },
        );
    }
  }

  // A missing "!" terminator is tolerated: everything has already been read.
  return { rows, cols, cells };
}

/** Compresses one row of `b`/`o` characters into run-length form. */
function encodeRow(cells: CellSet, row: number, cols: number): string {
  // Trailing dead cells carry no information and are omitted from canonical
  // output, so `bo` rather than `bob`.
  let lastLiveCol = -1;
  for (let col = cols - 1; col >= 0; col -= 1) {
    if (cells.has(toKey(row, col))) {
      lastLiveCol = col;
      break;
    }
  }

  if (lastLiveCol === -1) return '';

  let encoded = '';
  let runCharacter = '';
  let runLength = 0;

  const flush = (): void => {
    if (runLength === 0) return;
    encoded += (runLength > 1 ? String(runLength) : '') + runCharacter;
  };

  for (let col = 0; col <= lastLiveCol; col += 1) {
    const character = cells.has(toKey(row, col)) ? LIVE_CELL : DEAD_CELL;

    if (character === runCharacter) {
      runLength += 1;
      continue;
    }

    flush();
    runCharacter = character;
    runLength = 1;
  }
  flush();

  return encoded;
}

/**
 * Serializes a board to canonical RLE.
 *
 * Canonical means: one header line, runs compressed, and trailing dead cells
 * omitted both at the end of a row and at the end of the board. Without that
 * last part, two identical boards could serialize to different strings and the
 * round-trip check in §14 would compare unequal text for equal boards.
 */
export function serializeRLE(cells: CellSet, rows: number, cols: number): string {
  const encodedRows: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    encodedRows.push(encodeRow(cells, row, cols));
  }

  // Drop trailing empty rows for the same reason trailing dead cells go.
  while (encodedRows.length > 0 && encodedRows.at(-1) === '') {
    encodedRows.pop();
  }

  const header = `x = ${cols}, y = ${rows}, rule = ${RULE_HEADER}`;

  return `${header}\n${encodedRows.join(END_OF_ROW)}${END_OF_PATTERN}`;
}
