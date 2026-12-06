// The grid. Presentation only. NOT WIRED YET: see docs/product/GRID-DECISION.md - the first wiring attempt threw inside the
// library's header-group walk and the data page was reverted to its working table rather than left broken.
//
// Decision (docs/product/GRID-DECISION.md): TanStack Table, headless and MIT. It sorts, groups and lays out rows it is
// given, and it never computes a money figure. A group subtotal is supplied by the caller, computed from integer minor
// units by our own code, and this component only prints the string it is handed. No aggregation function from the
// library is registered on any column, so a wrong total cannot come from here: if a total is wrong, it is our bug.
import { createTable, getCoreRowModel, getSortedRowModel, getGroupedRowModel, getExpandedRowModel } from '../vendor/tanstack-table-core/index.mjs';
import { el } from './dom.js';

/**
 * createGrid({ columns, rows, groupBy, groupLabel, subtotal, onRow })
 * columns: [{ key, header, align?, cell?(row) -> string|Node, sortable? }]
 * groupBy: optional key to group rows under, in the order they arrive. subtotal(rowsOfGroup) -> string|Node shown in a
 * footer row for that group, or null for no footer. onRow(row) is called when a row is clicked.
 */
export function createGrid({ columns, rows, groupBy = null, subtotal = null, onRow = null }) {
  // The library keeps its state in the object we pass and reads every feature key from it, so every key it may touch is
  // present here. Passing only `sorting` made its header walk read columnPinning.left and columnOrder off undefined.
  const state = { sorting: [], columnOrder: [], columnVisibility: {}, columnPinning: { left: [], right: [] }, columnSizing: {}, columnFilters: [], globalFilter: null, grouping: [], expanded: {}, rowSelection: {}, pagination: { pageIndex: 0, pageSize: 25 } };
  const table = createTable({
    data: rows,
    columns: columns.map((c) => ({
      id: c.key,
      accessorFn: (row) => (c.accessor ? c.accessor(row) : row[c.key]),
      header: c.header,
      enableSorting: c.sortable !== false,
      sortingFn: 'alphanumeric',
    })),
    state,
    onStateChange: (updater) => { Object.assign(state, typeof updater === 'function' ? updater(state) : updater); render(); },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    // The header groups walk the grouped and expanded row models even when we do not group with them, so both are supplied.
    getGroupedRowModel: getGroupedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
  });

  const cellText = (c, row) => (c.cell ? c.cell(row) : row[c.key] ?? '');

  const rowNode = (row) => el('tr', { onclick: onRow ? () => onRow(row) : null, style: onRow ? 'cursor:pointer' : null },
    ...columns.map((c) => { const v = cellText(c, row); return el('td', { class: c.align === 'right' ? 'num' : null }, v); }));

  const headNode = () => el('thead', null, ...table.getHeaderGroups().map((hg) => el('tr', null,
    ...hg.headers.map((h) => {
      const sorted = h.column.getIsSorted();
      const label = `${h.column.columnDef.header}${sorted === 'asc' ? ' \u2191' : sorted === 'desc' ? ' \u2193' : ''}`;
      return el('th', { class: columns.find((c) => c.key === h.column.id)?.align === 'right' ? 'num' : null },
        h.column.getCanSort() ? el('button', { class: 'th-sort', text: label, onclick: h.column.getToggleSortingHandler() }) : el('span', { text: label }));
    }))));

  const bodyNode = () => {
    const sorted = table.getRowModel().rows.map((r) => r.original);
    if (!groupBy) return el('tbody', null, ...sorted.map(rowNode));
    const order = []; const groups = new Map();
    for (const r of sorted) { const k = groupBy(r); if (!groups.has(k)) { groups.set(k, []); order.push(k); } groups.get(k).push(r); }
    return el('tbody', null, ...order.flatMap((k) => {
      const inGroup = groups.get(k);
      const footer = subtotal ? subtotal(inGroup, k) : null;
      return [
        ...inGroup.map(rowNode),
        footer == null ? null : el('tr', { class: 'grid-subtotal' },
          el('td', { colspan: String(Math.max(1, columns.length - 1)) }, footer.label ?? ''),
          el('td', { class: 'num' }, footer.value ?? '')),
      ].filter(Boolean);
    }));
  };

  const host = el('div', { class: 'grid' });
  function render() { host.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, headNode(), bodyNode()))); }
  render();
  return { node: host };
}
