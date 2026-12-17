import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';

export interface TableColumn<T> {
  key: string;
  label: string;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  className?: string;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

interface AdminDataTableProps<T extends { id: number | string }> {
  rows: T[];
  columns: TableColumn<T>[];
  isLoading?: boolean;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (q: string) => void;
  filters?: React.ReactNode;
  selectable?: boolean;
  selectedIds?: Array<number | string>;
  onSelectionChange?: (ids: Array<number | string>) => void;
  bulkActions?: React.ReactNode;
  onRowClick?: (row: T) => void;
  emptyMessage?: string;
  page?: number;
  onPageChange?: (page: number) => void;
  hasMore?: boolean;
}

export function AdminDataTable<T extends { id: number | string }>({
  rows,
  columns,
  isLoading = false,
  searchPlaceholder = 'Search table...',
  searchValue,
  onSearchChange,
  filters,
  selectable = false,
  selectedIds = [],
  onSelectionChange,
  bulkActions,
  onRowClick,
  emptyMessage = 'No records found.',
  page,
  onPageChange,
  hasMore,
}: AdminDataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortValue) return rows;
    const copy = [...rows];
    copy.sort((a, b) => {
      const av = col.sortValue!(a);
      const bv = col.sortValue!(b);
      if (av === bv) return 0;
      const cmp = av < bv ? -1 : 1;
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [rows, columns, sortKey, sortDir]);

  const allVisibleSelected =
    sortedRows.length > 0 && sortedRows.every((r) => selectedSet.has(r.id));

  const toggleAll = () => {
    if (!onSelectionChange) return;
    if (allVisibleSelected) {
      onSelectionChange([]);
    } else {
      onSelectionChange(sortedRows.map((r) => r.id));
    }
  };

  const toggleOne = (id: number | string) => {
    if (!onSelectionChange) return;
    const next = new Set(selectedSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectionChange(Array.from(next));
  };

  const handleSort = (col: TableColumn<T>) => {
    if (!col.sortable || !col.sortValue) return;
    if (sortKey === col.key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(col.key);
      setSortDir('desc');
    }
  };

  return (
    <div className="space-y-3">
      {(onSearchChange || filters || (selectable && selectedIds.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E4E6EB] bg-white p-3 dark:border-[#3E4042] dark:bg-[#242526]">
          <div className="flex flex-wrap items-center gap-2">
            {onSearchChange && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                <input
                  type="text"
                  value={searchValue ?? ''}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-60 rounded-lg border border-[#CED0D4] bg-[#F0F2F5] py-1.5 pl-9 pr-3 text-sm text-[#050505] focus:border-[#0866FF] focus:bg-white focus:outline-none dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
              </div>
            )}
            {filters}
          </div>
          {selectable && selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#E7F3FF] px-3 py-1.5 text-xs font-semibold text-[#0866FF] dark:bg-[#0866FF]/20 dark:text-[#66A3FF]">
              <span>{selectedIds.length} selected</span>
              {bulkActions}
            </div>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-[#E4E6EB] bg-white shadow-xs dark:border-[#3E4042] dark:bg-[#242526]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E4E6EB] bg-[#F7F8FA] text-[0.75rem] font-semibold uppercase tracking-wide text-[#65676B] dark:border-[#3E4042] dark:bg-[#1C1D1E] dark:text-[#B0B3B8]">
                {selectable && (
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleAll}
                      aria-label="Select all rows"
                      className="h-4 w-4 rounded border-[#CED0D4] text-[#0866FF] focus:ring-[#0866FF]"
                    />
                  </th>
                )}
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`whitespace-nowrap px-3.5 py-3 ${
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                    } ${col.className || ''}`}
                  >
                    {col.sortable && col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col)}
                        className="inline-flex items-center gap-1 hover:text-[#050505] dark:hover:text-white"
                      >
                        <span>{col.label}</span>
                        {sortKey === col.key ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-[#0866FF]" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-[#0866FF]" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />
                        )}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#3E4042]">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    {selectable && <td className="px-3 py-3.5"><div className="h-4 w-4 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" /></td>}
                    {columns.map((col) => (
                      <td key={col.key} className="px-3.5 py-3.5">
                        <div className="h-4 w-24 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : sortedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length + (selectable ? 1 : 0)}
                    className="px-4 py-10 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]"
                  >
                    {emptyMessage}
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => {
                  const isSelected = selectedSet.has(row.id);
                  return (
                    <tr
                      key={row.id}
                      onClick={() => onRowClick?.(row)}
                      className={`transition-colors ${
                        onRowClick ? 'cursor-pointer' : ''
                      } ${
                        isSelected
                          ? 'bg-[#E7F3FF]/60 dark:bg-[#0866FF]/10'
                          : 'hover:bg-[#F7F8FA] dark:hover:bg-[#2F3031]'
                      }`}
                    >
                      {selectable && (
                        <td
                          className="px-3 py-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleOne(row.id)}
                            aria-label={`Select row ${row.id}`}
                            className="h-4 w-4 rounded border-[#CED0D4] text-[#0866FF] focus:ring-[#0866FF]"
                          />
                        </td>
                      )}
                      {columns.map((col) => (
                        <td
                          key={col.key}
                          className={`px-3.5 py-3 align-middle ${
                            col.align === 'right'
                              ? 'text-right'
                              : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          } ${col.className || ''}`}
                        >
                          {col.render(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {page !== undefined && onPageChange && (
          <div className="flex items-center justify-between border-t border-[#E4E6EB] bg-[#F7F8FA] px-4 py-2.5 text-xs text-[#65676B] dark:border-[#3E4042] dark:bg-[#1C1D1E] dark:text-[#B0B3B8]">
            <span>Page {page}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
                className="rounded-md border border-[#CED0D4] bg-white px-2.5 py-1 font-medium text-[#050505] disabled:opacity-40 dark:border-[#3E4042] dark:bg-[#242526] dark:text-[#E4E6EB]"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={hasMore === false}
                onClick={() => onPageChange(page + 1)}
                className="rounded-md border border-[#CED0D4] bg-white px-2.5 py-1 font-medium text-[#050505] disabled:opacity-40 dark:border-[#3E4042] dark:bg-[#242526] dark:text-[#E4E6EB]"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

