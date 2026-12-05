/** Offset pagination helper. */
export function paginate(page, size, total) {
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, page), pages);
  return { page: current, pages, offset: (current - 1) * size, size };
}
