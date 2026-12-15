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
