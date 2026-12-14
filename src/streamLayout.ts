export function fitStreams(count: number, width: number, height: number, gap = 10) {
  if (count < 1 || width <= 0 || height <= 0) return { width: 0, height: 0, columns: 1, rows: 1 };
  let best = { width: 0, height: 0, columns: 1, rows: count };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const tileWidth = Math.max(0, Math.min((width - gap * (columns - 1)) / columns, (height - gap * (rows - 1)) / rows * 16 / 9));
    if (tileWidth > best.width + 0.5) best = { width: tileWidth, height: tileWidth * 9 / 16, columns, rows };
  }
  return best;
}

export function resolveStreamSelection(available: string[], selected: string[] | null) {
  const valid = selected === null ? available : available.filter(id => selected.includes(id));
  return valid.length ? valid : available.slice(0, 1);
}
