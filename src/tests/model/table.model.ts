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
}

interface TableExtractionMetadata {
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

export interface RawColumnHeader {
  rowIndex: number | null;
  colIndex: number;
  label: string;
}

export interface RawCell {
  colIndex: number;
  value: string;
}

export interface RawRow {
  rowIndex: number | null;
  label: string;
  level?: number;
  indent?: number;
  hasChildren?: boolean;
  isExpanded?: boolean;
  cells: RawCell[];
}

export interface RawMatrixSnapshot {
  name: string;
  headers: RawColumnHeader[];
  rows: RawRow[];
  ariaRowCount?: number;
  ariaColCount?: number;
}

export interface ScrollResult {
  available: boolean;
  top: number;
  maxTop: number;
  clientHeight: number;
  changed: boolean;
  originalTop: number;
}