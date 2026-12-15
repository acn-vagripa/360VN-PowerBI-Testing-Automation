import type { TableModel } from './table.model';

// A KPI dashboard section: header + subheader + its visuals.
export interface KpiModel {
  header: string;
  subheader: string;
  content: ContentModel[];
}

export type ContentModel = TableContent | ChartContent | CardContent;

export interface TableContent {
  type: 'table';
  data: TableModel; // reuse the matrix/table extraction
}

export interface ChartContent {
  type: 'chart';
  data: unknown;
}

// A KPI card: one or more label/value metrics.
export interface CardContent {
  type: 'card';
  data: KpiCard;
}

export interface KpiCard {
  area: string; // e.g. "Win Rate", "Sales GiLC"
  subtitle?: string; // small text under the title bar, e.g. "(Notice: ...)"
  metrics: KpiMetric[];
}

export interface KpiMetric {
  label: KpiLabel;
  value: KpiValue;
  segment?: string; // e.g. "Small", "Mega"
}

// Label may be DOM text or an image.
export interface KpiLabel {
  text: string; // resolved label ('' if unresolved)
  source: 'text' | 'aria-label' | 'image-ocr' | 'image-hash' | 'unknown';
  image?: {
    src?: string; // often blob:
    alt?: string;
    hash?: string; // sha256 of bytes -> known-label map
    ocrText?: string;
    confidence?: number;
  };
}

export interface KpiValue {
  raw: string; // as displayed: "(2.4%)", "$39,787M", "108 bps"
  numeric: number | null; // negative for parentheses
  unit: 'percent' | 'bps' | 'currency' | 'number' | 'text';
}

export interface RawKpiImage {
  src: string | null;
  alt: string | null;
  hash: string | null;
}

// One cell of a "card (new)" visual: <h4> label, <p> value, plus any label images.
export interface RawKpiCell {
  label: string;
  value: string;
  ariaLabel: string | null;
  images: RawKpiImage[];
  // Secondary label/value pairs in the same cell, e.g. "GiLC vs POV:" / "N/A".
  extras: { label: string; value: string }[];
}
export interface RawKpiGrid {
  headers: { colIndex: number; label: string }[];
  rows: {
    rowIndex: number | null;
    label: string;
    cells: { colIndex: number; value: string }[];
  }[];
  rowCount: number | null;
  colCount: number | null;
}
export interface RawKpiVisual {
  grid?: RawKpiGrid;
  kind: 'textbox' | 'button' | 'grid' | 'card' | 'multirow' | 'slicer' | 'other';
  ariaLabel: string | null;
  title: string;
  text: string;
  images: RawKpiImage[];
  cells: RawKpiCell[];
}

export interface ExtractKpiOptions {
  // Base name of the output file, from the feature name (see featureOutputName); falls back to the header.
  outputName?: string;
  // Maps sha256 of an image label's bytes to its label, e.g. { 'ab12...': 'Win Rate' }.
  // Run once with the output hashes to build this map.
  knownImageLabels?: Record<string, string>;
  // Titles, subtitles and reference labels are not in the DOM text. They are declared by the
  // caller (the Cucumber feature); nothing is hard-coded here. All are keyed by the card's
  // first metric label, e.g. { Sales: 'Sales (GiLC)' }.
  cardTitles?: Record<string, string>;
  cardSubtitles?: Record<string, string>;
  // Keyed by the card's first metric label, then the reference row order.
  referenceLabels?: Record<string, string[]>;
  // Keyed by the table's first data column header, e.g. { 'Win $': 'Wins and Win Rates' }.
  tableTitles?: Record<string, string>;
}


// Height of the title strip directly above each visual, in CSS px. Adjust if the crop is off.
export const TITLE_BAR_HEIGHT_PX = 36;

export interface OcrCard {
  firstLabel: string; // first metric label, used to join OCR results to the extracted card
  title: string;
  subtitle: string;
  referenceLabels: string[]; // small labels beside reference values, in DOM order ('' if unreadable)
}

export interface OcrTable {
  firstHeader: string; // first data column header, used to join OCR results to the extracted table
  title: string;
}


// Same value formats as convert-powerbi-kpi.ts; order matters (specific first).
export const VALUE_PATTERN =
  /\(\d+(?:\.\d+)?\)\s?bps|\d+(?:\.\d+)?\s?bps|\(\d+(?:\.\d+)?%\)|\d+(?:\.\d+)?%|\$\d[\d,]*(?:\.\d+)?[MK]?|\d{1,3}(?:,\d{3})+|\d+\.\d+/g;

// Fallback when nothing matches the strict pattern: also accepts B/T suffixes, "x" multiples and bare numbers.
export const LOOSE_VALUE_PATTERN =
  /\(\d+(?:\.\d+)?\)\s?bps|\d+(?:\.\d+)?\s?bps|\(\$?\d[\d,]*(?:\.\d+)?%?\)|-?\$?\d[\d,]*(?:\.\d+)?\s?(?:%|[KMBT]\b|x\b)?/g;
export const RENDER_TIMEOUT_MS = 30_000;

export const NOISE_PATTERN = /Scroll (?:up|down|left|right)|ⓘ\s*Note/gi;
