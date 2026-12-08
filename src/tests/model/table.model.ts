export interface TableModel {
  name: string;
  columns: TableColumn[];
  rows: TableRow[];
  metadata: TableExtractionMetadata;
}

export interface TableColumn {
  id: string;
  label: string;
  ariaColIndex: number;
  groupPath: string[];
  format?: TableColumnFormat;
  description?: string;
}

export interface TableRow {
  id: string;
  label: string;
  ariaRowIndex?: number;
  level?: number;
  hasChildren?: boolean;
  isExpanded?: boolean;
  cells: Record<string, TableCell>;
  children?: TableRow[];
}

export interface TableCell {
  value: string | number | null;
  displayValue?: string;
  indicator?: TableCellIndicator;
}

export interface TableExtractionMetadata {
  extractedAt: string;
  initialRenderedRowCount: number;
  collectedRowCount: number;
  declaredRowCount?: number;
  declaredColumnCount?: number;
  virtualized: boolean | null;
  reachedScrollEnd: boolean;
  complete: boolean;
  collapsedRowCount: number;
}

export type TableColumnFormat =
  | 'text'
  | 'number'
  | 'percent'
  | 'currency'
  | 'basisPoints';

export type TableCellIndicator = 'good' | 'warning' | 'bad';