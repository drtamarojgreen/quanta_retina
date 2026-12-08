// Canvas geometry: the world is translated by (x, y) and scaled by `scale`.
export const MIN_SCALE = 0.3;
export const MAX_SCALE = 2.5;

export const screenToWorld = (point, view) => ({ x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale });

// Zooms by `factor` keeping the world point under `anchor` (canvas-relative) fixed.
export function zoomAt(view, anchor, factor) {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
  const world = screenToWorld(anchor, view);
  return { scale, x: anchor.x - world.x * scale, y: anchor.y - world.y * scale };
}

// A view that fits the given world-space boxes inside a viewport, with padding.
export function fitView(boxes, viewport, padding = 48) {
  if (boxes.length === 0) return { x: 0, y: 0, scale: 1 };
  const minX = Math.min(...boxes.map(b => b.x)); const minY = Math.min(...boxes.map(b => b.y));
  const maxX = Math.max(...boxes.map(b => b.x + b.width)); const maxY = Math.max(...boxes.map(b => b.y + b.height));
  const scale = Math.min(1.25, Math.max(MIN_SCALE, Math.min((viewport.width - padding * 2) / (maxX - minX || 1), (viewport.height - padding * 2) / (maxY - minY || 1))));
  return { scale, x: (viewport.width - (maxX - minX) * scale) / 2 - minX * scale, y: (viewport.height - (maxY - minY) * scale) / 2 - minY * scale };
}

// Edges leave a node's right edge (output port) and enter the next node's left edge (input port).
export const outputPort = box => ({ x: box.x + box.width, y: box.y + box.height / 2 });
export const inputPort = box => ({ x: box.x, y: box.y + box.height / 2 });

export function edgePath(start, end) {
  const bend = Math.max(40, Math.abs(end.x - start.x) / 2);
  return `M${start.x},${start.y} C${start.x + bend},${start.y} ${end.x - bend},${end.y} ${end.x},${end.y}`;
}

export const snap = (value, grid = 20) => Math.round(value / grid) * grid;

// Midpoint of edgePath's cubic Bezier (t = 0.5), used to place the edge label.
export function edgeMidpoint(start, end) {
  const bend = Math.max(40, Math.abs(end.x - start.x) / 2);
  return { x: 0.125 * start.x + 0.375 * (start.x + bend) + 0.375 * (end.x - bend) + 0.125 * end.x, y: 0.5 * start.y + 0.5 * end.y };
}

// ---- What is in view (for drawing only that on large projects) ----------------------------

// The world-space rectangle a viewport shows, widened by `margin` screen pixels on every side.
export function visibleWorldRect(view, viewport, margin = 0) {
  const topLeft = screenToWorld({ x: -margin, y: -margin }, view);
  const bottomRight = screenToWorld({ x: viewport.width + margin, y: viewport.height + margin }, view);
  return { x: topLeft.x + 0, y: topLeft.y + 0, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y }; // + 0 turns -0 into 0
}

export const intersects = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// A box containing edgePath's curve: a cubic Bezier lies inside its control points' hull.
export function edgeBounds(start, end) {
  const bend = Math.max(40, Math.abs(end.x - start.x) / 2);
  const xs = [start.x, start.x + bend, end.x - bend, end.x]; const ys = [start.y, end.y];
  const x = Math.min(...xs); const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y || 1 };
}

// The rows [first, last) of a fixed-height list to draw for a scroll position, with `overscan`
// extra rows either side so a quick scroll never shows a gap.
export function rowWindow(scrollTop, viewportHeight, rowHeight, count, overscan = 8) {
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const last = Math.min(count, Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan);
  return { first, last: Math.max(first, last) };
}
