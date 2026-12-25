const natural = (n: number) => Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;

/** 只排整行。隐藏或尚未完成布局时也保证分母为正。 */
export function itemCapacity(height: number, columns: number, rowHeight: number, gap: number) {
  const cols = Math.max(1, natural(columns));
  if (!Number.isFinite(rowHeight) || rowHeight <= 0) return cols;
  const space = Number.isFinite(gap) ? Math.max(0, gap) : 0;
  return cols * Math.max(1, natural((height + space) / (rowHeight + space)));
}

/** 用结果序号定位，避免多次缩放时反复按页首取整而向前漂移。 */
export function itemPage(total: number, capacity: number, anchor: number) {
  const size = Math.max(1, natural(capacity));
  const pages = Math.max(1, Math.ceil(natural(total) / size));
  const page = Math.min(pages - 1, Math.floor(natural(anchor) / size));
  return { page, pages, start: page * size, end: (page + 1) * size };
}
