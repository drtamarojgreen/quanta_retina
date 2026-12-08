import { CONNECTION_TYPES, connectionLabel, connectionType, dependency } from '../models/connection_types.js';
import { kindLabel } from '../models/catalog.js';
import { currentLocale, formatNumber, t } from '../i18n/i18n.js';
import { initials, taskPriorityLabel, taskStatusLabel } from '../models/tasks.js';
import { formatRange } from '../models/timeline.js';
import { edgeBounds, edgeMidpoint, edgePath, fitView, inputPort, intersects, outputPort, screenToWorld, snap, visibleWorldRect, zoomAt } from '../models/geometry.js';
import { el, replaceChildren, svg } from './dom.js';
import { policyBadge } from './palette_view.js';

const DRAG_THRESHOLD = 4;
// Above this many elements only the cards and connections in view (plus half a screen around
// it) are in the page; panning and zooming draw the rest as they come into view.
export const DRAW_ALL_UP_TO = 150;
// Size assumed for a card that has never been drawn (the CSS width; a typical height).
const CARD = { width: 190, height: 96 };
// Zoomed out this far on a large project, cards show only their title: the detail is too
// small to read, and a quarter of the elements keeps panning smooth.
export const COMPACT_BELOW_SCALE = 0.55;

// Renders the project graph and turns pointer gestures into high-level events:
// onAddAt(typeKey, point), onSelect(selection), onMoveNode(id, x, y), onConnect(fromId, toId).
export class CanvasView {
  constructor(root) {
    this.root = root; this.handlers = {}; this.view = { x: 0, y: 0, scale: 1 };
    this.project = null; this.selection = null; this.nodeElements = new Map(); this.edgeElements = new Map(); this.sizes = new Map(); this.inView = null;
    this.edges = svg('svg', { class: 'edge-layer', 'aria-hidden': 'true' }, this.markerDefs());
    this.world = el('div', { class: 'world' }, this.edges);
    this.empty = el('div', { class: 'canvas-empty' });
    this.status = el('p', { class: 'canvas-status', role: 'status', hidden: true });
    replaceChildren(this.root, this.world, this.empty, this.status);
    this.root.addEventListener('pointerdown', event => this.onPointerDown(event));
    this.root.addEventListener('wheel', event => this.onWheel(event), { passive: false });
    this.root.addEventListener('dragover', event => { if (this.project) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
    this.root.addEventListener('drop', event => this.onDrop(event));
    this.root.addEventListener('keydown', event => {
      const node = event.target.closest?.('[data-node-id]');
      if (node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); this.handlers.onSelect?.({ kind: 'node', id: node.dataset.nodeId }); }
    });
    this.applyView();
  }

  bind(handlers) { this.handlers = handlers; }

  // A viewer can select and pan, but not move, connect, or drop anything.
  setReadOnly(readOnly) { this.readOnly = readOnly; this.root.classList.toggle('read-only', readOnly); }

  markerDefs() {
    return svg('defs', {}, CONNECTION_TYPES.map(type => svg('marker', {
      id: `arrow-${type.value}`, viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse'
    }, svg('path', { d: 'M0,0 L10,5 L0,10 z', fill: type.color }))));
  }

  render(project, selection, { emptyMessage } = {}) {
    // Rebuilding mid-drag would detach the node being dragged; apply it on release instead.
    if (this.dragging) { this.pendingRender = [project, selection, { emptyMessage }]; return; }
    this.project = project; this.selection = selection; this.emptyMessage = emptyMessage;
    const all = project?.nodes ?? [];
    this.root.dataset.elementCount = String(all.length);
    // On a large project only what is in view is drawn, plus the selected and focused cards so
    // neither selection nor keyboard focus is ever lost by panning away.
    this.inView = all.length > DRAW_ALL_UP_TO ? this.visibleRect() : null;
    const focusedId = this.root.ownerDocument.activeElement?.dataset?.nodeId;
    const drawn = this.inView
      ? all.filter(node => (selection?.kind === 'node' && selection.id === node.id) || node.id === focusedId || intersects(this.estimatedBox(node), this.inView))
      : all;
    this.status.hidden = !this.inView;
    this.status.textContent = this.inView ? t('canvas.showing', { shown: drawn.length, total: all.length }) : '';
    this.empty.hidden = Boolean(project && project.nodes.length);
    this.empty.textContent = project ? t('canvas.empty_project') : emptyMessage;
    // Cards are kept when nothing they show has changed, so an edit to one element on a large
    // project rebuilds one card rather than all of them.
    this.compact = Boolean(this.inView) && this.view.scale < COMPACT_BELOW_SCALE;
    const windowKey = `${project?.plannedStartOn}|${project?.plannedEndOn}|${currentLocale()}|${this.compact}`;
    const previous = this.nodeElements; this.nodeElements = new Map();
    for (const node of drawn) {
      const selected = selection?.kind === 'node' && selection.id === node.id;
      const signature = `${windowKey}|${selected}|${JSON.stringify(node)}`;
      let element = previous.get(node.id);
      if (!element || element.cardSignature !== signature) {
        const fresh = this.nodeElement(node);
        fresh.cardSignature = signature;
        if (element) element.replaceWith(fresh); else this.world.append(fresh);
        element = fresh;
      }
      previous.delete(node.id);
      this.nodeElements.set(node.id, element);
    }
    for (const stale of previous.values()) stale.remove();
    for (const orphan of this.world.querySelectorAll('.workflow-node')) if (!this.nodeElements.has(orphan.dataset.nodeId)) orphan.remove();
    this.renderEdges();
    if (this.fitPending && this.root.getBoundingClientRect().width) this.fit();
  }

  // Moves the highlight without rebuilding anything.
  showSelection(selection) {
    if (this.dragging) { if (this.pendingRender) this.pendingRender[1] = selection; else this.selection = selection; return; }
    // A card selected elsewhere (the timeline) may not be drawn yet on a large project.
    if (selection?.kind === 'node' && !this.nodeElements.has(selection.id)) return this.render(this.project, selection, { emptyMessage: this.emptyMessage });
    this.selection = selection;
    for (const [id, element] of this.nodeElements) {
      const selected = selection?.kind === 'node' && selection.id === id;
      element.classList.toggle('selected', selected);
      element.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
    for (const edge of this.edges.querySelectorAll('g.edge')) {
      edge.classList.toggle('selected', selection?.kind === 'edge' && selection.id === edge.dataset.connectionId);
    }
  }

  nodeElement(node) {
    const selected = this.selection?.kind === 'node' && this.selection.id === node.id;
    const attrs = {
      class: `workflow-node kind-${node.kind.toLowerCase()} type-${node.type.key}${selected ? ' selected' : ''}`,
      dataset: { nodeId: node.id }, tabindex: '0', role: 'button', 'aria-pressed': selected ? 'true' : 'false',
      'aria-label': t('canvas.node_label', { title: node.label, kind: kindLabel(node.kind), type: node.type.label }),
      style: { left: `${Number(node.positionX)}px`, top: `${Number(node.positionY)}px`, ...(node.width ? { width: `${Number(node.width)}px` } : {}), ...(node.height ? { minHeight: `${Number(node.height)}px` } : {}) }
    };
    if (node.type.key === 'text_box') return el('div', { ...attrs, class: `${attrs.class} annotation-text`, 'data-content': '' }, node.label);
    if (node.isAnnotation) return el('div', attrs, el('div', { class: 'node-type', 'data-content': '' }, node.type.label), el('div', { class: 'node-title', 'data-content': '' }, node.label));
    if (this.compact) {
      return el('div', { ...attrs, class: `${attrs.class} compact` },
        el('span', { class: 'port input', title: t('canvas.input_port') }),
        el('div', { class: 'node-title', 'data-content': '' }, node.label),
        el('span', { class: 'port output', title: t('canvas.output_port') }));
    }

    const outside = this.project && node.isScheduled && ((this.project.plannedStartOn && node.plannedStartOn < this.project.plannedStartOn) || (this.project.plannedEndOn && node.plannedEndOn > this.project.plannedEndOn));
    return el('div', attrs,
      el('span', { class: 'port input', title: t('canvas.input_port') }),
      el('div', { class: 'node-header' }, el('span', { class: 'kind-chip' }, kindLabel(node.kind)), el('span', { class: 'node-type', 'data-content': '' }, node.type.label), policyBadge(node.costPolicy)),
      el('div', { class: 'node-title', 'data-content': '' }, node.label),
      el('div', { class: `node-cost${node.estimate?.status === 'PRICED' ? '' : ' missing'}` }, node.estimatedCost),
      node.materialsText ? el('div', { class: 'node-materials' }, `📦 ${node.materialsText}`) : null,
      this.taskRow(node),
      node.isScheduled ? el('div', { class: `node-dates${outside ? ' warning' : ''}`, title: outside ? t('schedule.outside_window_short') : null }, `${outside ? '⚠ ' : ''}${formatRange(node.plannedStartOn, node.plannedEndOn)}`) : el('div', { class: 'node-dates muted' }, t('schedule.not_scheduled')),
      el('span', { class: 'port output', title: t('canvas.output_port') }));
  }

  // Where a card is, from its data: drawn cards are measured instead (see boxFor).
  estimatedBox(node) {
    const size = this.sizes.get(node.id);
    return { x: Number(node.positionX) || 0, y: Number(node.positionY) || 0,
      width: Number(node.width) || size?.width || CARD.width, height: Number(node.height) || size?.height || CARD.height };
  }

  visibleRect() {
    const rect = this.root.getBoundingClientRect();
    return visibleWorldRect(this.view, rect, Math.max(rect.width, rect.height) / 2);
  }

  // Panning or zooming a large project draws what came into view, once per frame.
  drawInView() {
    if (!this.inView || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      if (!this.dragging && this.project) this.render(this.project, this.selection, { emptyMessage: this.emptyMessage });
    });
  }

  // Status, a high priority, the assignee's initials, and up to three tags.
  taskRow(node) {
    const shown = node.tags.slice(0, 3);
    return el('div', { class: 'node-task' },
      el('span', { class: `status-chip status-${node.taskStatus.toLowerCase()}` }, taskStatusLabel(node.taskStatus)),
      ['HIGH', 'URGENT'].includes(node.taskPriority) ? el('span', { class: `priority-chip priority-${node.taskPriority.toLowerCase()}` }, taskPriorityLabel(node.taskPriority)) : null,
      node.assignee ? el('span', { class: 'assignee-chip', title: t('task.assigned_to', { email: node.assignee.email }), 'data-content': '' }, initials(node.assignee.email)) : null,
      shown.map(tag => el('span', { class: `tag-chip tag-${tag.color}`, 'data-content': '' }, tag.name)),
      node.tags.length > shown.length ? el('span', { class: 'tag-chip more' }, `+${formatNumber(node.tags.length - shown.length)}`) : null);
  }

  boxFor(id) {
    const element = this.nodeElements.get(id);
    if (!element) return null;
    return { x: element.offsetLeft, y: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight };
  }

  // Every box is measured before any edge is written: reading layout between writes would
  // force a fresh layout per edge, which made large projects quadratic to draw. Cards that are
  // not drawn use their stored position and last measured size.
  renderEdges() {
    const boxes = new Map([...this.nodeElements.keys()].map(id => [id, this.boxFor(id)]));
    for (const [id, box] of boxes) this.sizes.set(id, { width: box.width, height: box.height });
    const nodes = new Map((this.project?.nodes ?? []).map(node => [node.id, node]));
    const boxOf = id => boxes.get(id) ?? (nodes.has(id) ? this.estimatedBox(nodes.get(id)) : null);
    // Like cards, an edge is rebuilt only when what it shows changed; panning reuses them all.
    const fresh = this.root.ownerDocument.createDocumentFragment();
    const previous = this.edgeElements; this.edgeElements = new Map();
    for (const connection of this.project?.connections ?? []) {
      const from = boxOf(connection.fromNodeId); const to = boxOf(connection.toNodeId);
      if (!from || !to) continue;
      const start = outputPort(from); const end = inputPort(to);
      if (this.inView && !intersects(edgeBounds(start, end), this.inView)) continue;
      const type = connectionType(connection.type);
      const d = edgePath(start, end);
      const selected = this.selection?.kind === 'edge' && this.selection.id === connection.id;
      const finishFirst = connection.dependency === 'FINISH_TO_START';
      const label = `${connection.scheduleConflict ? '⚠ ' : ''}${connectionLabel(type)}${finishFirst ? ` · ${t(dependency(connection.dependency).shortKey)}` : ''}`;
      const signature = `${d}|${selected}|${connection.scheduleConflict}|${label}|${type.value}`;
      let group = previous.get(connection.id);
      if (!group || group.edgeSignature !== signature) {
        group?.remove();
        const mid = edgeMidpoint(start, end);
        group = svg('g', { class: `edge${selected ? ' selected' : ''}${connection.scheduleConflict ? ' conflict' : ''}${finishFirst ? ' finish-first' : ''}`, dataset: { connectionId: connection.id } },
          connection.scheduleConflict ? svg('title', {}, connection.scheduleConflict) : null,
          svg('path', { class: 'edge-hit', d }),
          svg('path', { class: 'edge-line', d, stroke: type.color, 'stroke-dasharray': type.dash || null, 'marker-end': `url(#arrow-${type.value})` }),
          svg('text', { class: 'edge-label', x: String(mid.x), y: String(mid.y - 6), 'text-anchor': 'middle' }, label));
        group.edgeSignature = signature;
        fresh.append(group);
      }
      previous.delete(connection.id);
      this.edgeElements.set(connection.id, group);
    }
    for (const stale of previous.values()) stale.remove();
    this.edges.append(fresh);
  }

  // ---- Gestures -------------------------------------------------------------

  canvasPoint(event) {
    const rect = this.root.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  onPointerDown(event) {
    if (event.button !== 0 || !this.project) return;
    const port = event.target.closest('.port.output');
    const nodeElement = event.target.closest('.workflow-node');
    const edge = event.target.closest('g.edge');
    // A viewer can select and pan, but not move or connect anything.
    if (this.readOnly && nodeElement) { this.handlers.onSelect?.({ kind: 'node', id: nodeElement.dataset.nodeId }); return; }
    if (port && nodeElement) return this.startConnecting(event, nodeElement);
    if (nodeElement) return this.startDraggingNode(event, nodeElement);
    if (edge) { this.handlers.onSelect?.({ kind: 'edge', id: edge.dataset.connectionId }); return; }
    this.startPanning(event);
  }

  track(event, onMove, onUp) {
    const pointerId = event.pointerId;
    const move = e => { if (e.pointerId === pointerId) onMove(e); };
    const up = e => {
      if (e.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      onUp(e);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }

  startDraggingNode(event, element) {
    const origin = { x: event.clientX, y: event.clientY, left: element.offsetLeft, top: element.offsetTop };
    const id = element.dataset.nodeId;
    let moved = false; let left = origin.left; let top = origin.top;
    this.dragging = true;
    this.track(event, e => {
      if (!moved && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_THRESHOLD) return;
      // The card's position no longer matches the data it was drawn from, so it must be
      // redrawn on the next render even if that data is restored (say, a rejected move).
      if (!moved) element.cardSignature = null;
      moved = true; element.classList.add('dragging');
      left = origin.left + (e.clientX - origin.x) / this.view.scale; top = origin.top + (e.clientY - origin.y) / this.view.scale;
      element.style.left = `${left}px`; element.style.top = `${top}px`;
      this.renderEdges();
    }, () => {
      this.dragging = false;
      element.classList.remove('dragging');
      const pending = this.pendingRender; this.pendingRender = null;
      if (!moved) { if (pending) this.render(...pending); return this.handlers.onSelect?.({ kind: 'node', id }); }
      const x = Math.max(0, snap(left)); const y = Math.max(0, snap(top));
      const node = this.project?.nodes.find(item => item.id === id);
      if (node) { node.positionX = x; node.positionY = y; }
      if (pending) this.render(...pending);
      else { element.style.left = `${x}px`; element.style.top = `${y}px`; this.renderEdges(); }
      this.handlers.onMoveNode?.(id, x, y);
    });
  }

  startConnecting(event, fromElement) {
    event.preventDefault();
    const fromId = fromElement.dataset.nodeId;
    const start = outputPort(this.boxFor(fromId));
    const preview = svg('path', { class: 'edge-preview', d: edgePath(start, start) });
    this.edges.append(preview); this.root.classList.add('connecting');
    let target = null;
    this.track(event, e => {
      const end = screenToWorld(this.canvasPoint(e), this.view);
      const hovered = document.elementFromPoint(e.clientX, e.clientY)?.closest('.workflow-node');
      target?.classList.remove('connect-target');
      target = hovered && hovered !== fromElement && !hovered.classList.contains('kind-annotation') ? hovered : null;
      target?.classList.add('connect-target');
      preview.setAttribute('d', edgePath(start, target ? inputPort(this.boxFor(target.dataset.nodeId)) : end));
    }, () => {
      preview.remove(); this.root.classList.remove('connecting');
      target?.classList.remove('connect-target');
      if (target) this.handlers.onConnect?.(fromId, target.dataset.nodeId);
    });
  }

  startPanning(event) {
    const origin = { x: event.clientX, y: event.clientY, view: { ...this.view } };
    let moved = false;
    this.root.classList.add('panning');
    this.track(event, e => {
      if (!moved && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_THRESHOLD) return;
      moved = true;
      this.view = { ...origin.view, x: origin.view.x + e.clientX - origin.x, y: origin.view.y + e.clientY - origin.y };
      this.applyView();
    }, () => {
      this.root.classList.remove('panning');
      if (!moved) this.handlers.onSelect?.(null);
    });
  }

  onWheel(event) {
    event.preventDefault();
    this.view = zoomAt(this.view, this.canvasPoint(event), event.deltaY < 0 ? 1.1 : 1 / 1.1);
    this.applyView();
  }

  onDrop(event) {
    const typeKey = event.dataTransfer.getData('application/x-quanta-type');
    if (!typeKey || !this.project || this.readOnly) return;
    event.preventDefault();
    const point = screenToWorld(this.canvasPoint(event), this.view);
    this.handlers.onAddAt?.(typeKey, { x: Math.max(0, snap(point.x - 90)), y: Math.max(0, snap(point.y - 30)) });
  }

  // ---- View transform ---------------------------------------------------------

  zoom(factor) {
    const rect = this.root.getBoundingClientRect();
    this.view = zoomAt(this.view, { x: rect.width / 2, y: rect.height / 2 }, factor);
    this.applyView();
  }

  fit() {
    // While the graph is hidden (the timeline is showing) there is no viewport to fit to;
    // fit the next time the canvas is drawn with a size.
    const size = this.root.getBoundingClientRect();
    if (!size.width || !size.height) { this.fitPending = true; return; }
    this.fitPending = false;
    const boxes = (this.project?.nodes ?? []).map(node => this.nodeElements.has(node.id) ? this.boxFor(node.id) : this.estimatedBox(node));
    const rect = this.root.getBoundingClientRect();
    this.view = fitView(boxes, { width: rect.width, height: rect.height });
    this.applyView();
  }

  // A free spot for a component added by clicking: just right of the visible content, inside the viewport.
  nextSpawnPoint() {
    const rect = this.root.getBoundingClientRect();
    const topLeft = screenToWorld({ x: 40, y: 40 }, this.view);
    const count = this.project?.nodes.length ?? 0;
    const columns = Math.max(1, Math.floor((rect.width / this.view.scale - 80) / 220));
    return { x: snap(topLeft.x + (count % columns) * 220), y: snap(topLeft.y + Math.floor(count / columns) % 6 * 120) };
  }

  applyView() {
    const { x, y, scale } = this.view;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.root.style.backgroundPosition = `${x}px ${y}px`;
    this.root.style.backgroundSize = `${20 * scale}px ${20 * scale}px`;
    this.handlers.onViewChange?.(this.view);
    this.drawInView();
  }
}
