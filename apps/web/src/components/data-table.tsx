"use client";

import {
  type ColumnDef,
  type ExpandedState,
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type PaginationState,
  type Row,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, type SyntheticEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  /** Initial number of rows per page. Defaults to the project standard of 10. */
  pageSize?: number;
  /** Optional global search input. */
  searchPlaceholder?: string;
  /** Optional filters/actions rendered alongside the global search field. */
  toolbarContent?: ReactNode;
  /** Resets the page index when an external filter set changes. */
  paginationResetKey?: string | number;
  /** Hide the table container border when the surrounding card already provides one. */
  bordered?: boolean;
  /** Controlled server-side pagination options. */
  manualPagination?: boolean;
  pageCount?: number;
  rowCount?: number;
  pagination?: PaginationState;
  onPaginationChange?: (pagination: PaginationState) => void;
  /** Optional expandable row content, used for detailed raid pull charts. */
  renderSubComponent?: (row: TData) => ReactNode;
  /** Optional predicate to disable row expansion for selected rows. */
  canExpandRow?: (row: TData) => boolean;
  /** Optional visible-column widths; enables a fixed table layout. */
  fixedColumnWidths?: string[];
  getRowId?: (row: TData, index: number) => string;
  getRowClassName?: (row: Row<TData>) => string | undefined;
  onRowClick?: (row: TData) => void;
}

/**
 * Shared TanStack-powered data table with consistent sorting, filtering, and pagination.
 *
 * @param props Table columns, rows, and optional interaction settings.
 * @returns An accessible table and pagination controls.
 * @remarks The default page length is 10; server pagination can be controlled by the caller.
 */
export function DataTable<TData, TValue>({
  columns,
  data,
  pageSize = 10,
  searchPlaceholder,
  toolbarContent,
  paginationResetKey,
  bordered = true,
  manualPagination = false,
  pageCount,
  rowCount,
  pagination: controlledPagination,
  onPaginationChange,
  renderSubComponent,
  canExpandRow,
  fixedColumnWidths,
  getRowId,
  getRowClassName,
  onRowClick,
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [localPagination, setLocalPagination] = useState<PaginationState>({ pageIndex: 0, pageSize });
  const pagination = controlledPagination ?? localPagination;
  const table = useReactTable({
    data,
    columns,
    getRowId,
    state: { sorting, globalFilter, pagination, expanded },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onExpandedChange: setExpanded,
    onPaginationChange: (updater) => {
      const next = typeof updater === "function" ? updater(pagination) : updater;
      if (onPaginationChange) onPaginationChange(next);
      else setLocalPagination(next);
    },
    globalFilterFn: "includesString",
    manualPagination,
    pageCount,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: manualPagination ? undefined : getPaginationRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getRowCanExpand: (row) => Boolean(renderSubComponent && (canExpandRow ? canExpandRow(row.original) : true)),
    autoResetPageIndex: false,
  });
  useEffect(() => {
    if (paginationResetKey !== undefined) table.setPageIndex(0);
  }, [paginationResetKey, table]);
  const canPreviousPage = table.getCanPreviousPage();
  const canNextPage = table.getCanNextPage();
  const visibleRows = table.getRowModel().rows;
  const totalRows = rowCount ?? table.getFilteredRowModel().rows.length;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {searchPlaceholder || toolbarContent ? (
        <div className={`flex flex-wrap items-center gap-2 ${toolbarContent ? "" : "justify-end"}`}>
          {toolbarContent}
          {searchPlaceholder ? (
            <Input
              className={toolbarContent ? "ml-auto w-full sm:w-64" : "max-w-sm"}
              value={globalFilter}
              onChange={(event) => setGlobalFilter(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
            />
          ) : null}
        </div>
      ) : null}
      <div className={`w-full min-w-0 overflow-x-auto ${bordered ? "rounded-md border" : ""}`}>
        <table
          className={fixedColumnWidths ? "w-full table-fixed caption-bottom text-sm" : "w-full caption-bottom text-sm"}
        >
          {fixedColumnWidths ? (
            <colgroup>
              {table.getVisibleLeafColumns().map((column, index) => (
                <col key={column.id} style={{ width: fixedColumnWidths[index] }} />
              ))}
            </colgroup>
          ) : null}
          <thead className="[&_tr]:border-b">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b transition-colors">
                {headerGroup.headers.map((header) => (
                  <th key={header.id} colSpan={header.colSpan} className="h-10 px-3 text-left align-middle font-medium">
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {header.column.getIsSorted() === "asc" ? (
                          <ArrowUp className="size-3.5 text-muted-foreground" />
                        ) : header.column.getIsSorted() === "desc" ? (
                          <ArrowDown className="size-3.5 text-muted-foreground" />
                        ) : (
                          <ArrowUpDown className="size-3.5 text-muted-foreground/60" />
                        )}
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="[&_tr:last-child]:border-0">
            {visibleRows.length ? (
              visibleRows.map((row) => (
                <FragmentRow
                  key={row.id}
                  row={row}
                  columnCount={table.getVisibleLeafColumns().length}
                  renderSubComponent={renderSubComponent}
                  className={getRowClassName?.(row) ?? (row.getCanExpand() ? "cursor-pointer" : undefined)}
                  onClick={
                    onRowClick
                      ? () => onRowClick(row.original)
                      : row.getCanExpand() && renderSubComponent
                        ? (event) => {
                            if (event.target instanceof Element && event.target.closest("[data-member-role-detail]")) {
                              return;
                            }
                            row.toggleExpanded();
                          }
                        : undefined
                  }
                  isExpanded={expanded === true || (typeof expanded === "object" && Boolean(expanded[row.id]))}
                />
              ))
            ) : (
              <tr>
                <td
                  colSpan={table.getVisibleLeafColumns().length}
                  className="h-24 px-3 text-center text-muted-foreground"
                >
                  暂无数据
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            {totalRows ? (
              <>
                {pagination.pageIndex * pagination.pageSize + 1}–
                {manualPagination
                  ? pagination.pageIndex * pagination.pageSize + visibleRows.length
                  : Math.min((pagination.pageIndex + 1) * pagination.pageSize, totalRows)}
                {` / ${totalRows} 条`}
              </>
            ) : (
              "0 条"
            )}
          </span>
          <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
            <span>每页</span>
            <Select
              aria-label="每页行数"
              value={String(pagination.pageSize)}
              onValueChange={(value) => table.setPageSize(Number(value))}
            >
              <SelectTrigger className="w-16 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="w-28 min-w-28">
                {[10, 20, 50, 100].map((size) => (
                  <SelectItem key={size} value={String(size)} textValue={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span>条</span>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <span className="text-muted-foreground tabular-nums">
            第 {pagination.pageIndex + 1} 页{table.getPageCount() > 0 ? ` / ${table.getPageCount()} 页` : ""}
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="上一页"
            disabled={!canPreviousPage}
            onClick={() => table.previousPage()}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="下一页"
            disabled={!canNextPage}
            onClick={() => table.nextPage()}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}

function FragmentRow<TData>({
  row,
  columnCount,
  renderSubComponent,
  className,
  onClick,
  isExpanded,
}: {
  row: Row<TData>;
  columnCount: number;
  renderSubComponent?: (row: TData) => ReactNode;
  className?: string;
  onClick?: (event: SyntheticEvent<HTMLTableRowElement>) => void;
  isExpanded: boolean;
}) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <>
      <tr
        data-state={row.getIsSelected() ? "selected" : undefined}
        aria-expanded={row.getCanExpand() ? isExpanded : undefined}
        className={`border-b transition-colors hover:bg-muted/50 ${className ?? ""}`}
        onClick={row.getCanExpand() ? onClick : undefined}
        onKeyDown={
          onClick
            ? (event) => {
                if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  onClick(event);
                }
              }
            : undefined
        }
        tabIndex={onClick ? 0 : undefined}
      >
        {row.getVisibleCells().map((cell) => (
          <td key={cell.id} className="p-3 align-middle">
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>
        ))}
      </tr>
      {row.getCanExpand() && renderSubComponent ? (
        <tr aria-hidden={!isExpanded} className="border-0">
          <td colSpan={columnCount} className="border-0 p-0">
            <motion.div
              aria-hidden={!isExpanded}
              inert={!isExpanded}
              initial={false}
              animate={{ height: isExpanded ? "auto" : 0, opacity: isExpanded ? 1 : 0 }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden bg-muted/20"
            >
              <div className="p-4">{renderSubComponent(row.original)}</div>
            </motion.div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
