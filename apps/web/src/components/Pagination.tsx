function pageItems(current: number, totalPages: number): Array<number | '...'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const numbers = Array.from(
    new Set([1, totalPages, current - 1, current, current + 1]),
  )
    .filter((page) => page >= 1 && page <= totalPages)
    .sort((a, b) => a - b);
  const result: Array<number | '...'> = [];
  let previous = 0;
  for (const page of numbers) {
    if (previous && page - previous > 1) result.push('...');
    result.push(page);
    previous = page;
  }
  return result;
}

export function Pagination({
  page,
  totalPages,
  total,
  pageSize,
  loading = false,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  loading?: boolean;
  onPageChange: (page: number) => void;
}) {
  return (
    <div
      className="row wrap gap-8 pagination"
      style={{
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 14,
      }}
    >
      <span className="small muted">
        共 {total} 条 · 每页 {pageSize} 条 · 第 {page} / {totalPages} 页
      </span>
      <div className="row wrap gap-6" style={{ alignItems: 'center' }}>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          上一页
        </button>
        {pageItems(page, totalPages).map((item, index) =>
          item === '...' ? (
            <span key={`ellipsis-${index}`} className="small muted">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              className={`btn btn-sm ${item === page ? 'btn-primary' : 'btn-ghost'}`}
              disabled={loading || item === page}
              onClick={() => onPageChange(item)}
            >
              {item}
            </button>
          ),
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={loading || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          下一页
        </button>
      </div>
    </div>
  );
}
