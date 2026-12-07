export class EditorView {
  constructor() {
    this.palette = document.querySelector('#palette'); this.canvas = document.querySelector('#canvas'); this.properties = document.querySelector('#properties'); this.summary = document.querySelector('#summary');
  }
  renderPalette(types) {
    this.palette.replaceChildren(...types.map(type => {
      const item = document.createElement('div'); item.className = `palette-node ${type.isQuanta ? 'quanta' : ''}`; item.draggable = true; item.dataset.typeKey = type.key; item.textContent = type.label; return item;
    }));
  }
  renderWorkflow(workflow, selectedKey, selectedKeys = []) {
    this.canvas.replaceChildren();
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%'); svg.style.position = 'absolute'; svg.style.inset = '0'; svg.style.pointerEvents = 'none';
    workflow.connections.forEach(connection => {
      const from = workflow.nodes.find(node => node.id === connection.fromNodeId); const to = workflow.nodes.find(node => node.id === connection.toNodeId);
      if (!from || !to) return;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(Number(from.positionX) + 60)); line.setAttribute('y1', String(Number(from.positionY) + 24));
      line.setAttribute('x2', String(Number(to.positionX) + 60)); line.setAttribute('y2', String(Number(to.positionY) + 24));
      line.setAttribute('stroke', '#8292a8'); line.setAttribute('stroke-width', '2'); svg.append(line);
    });
    this.canvas.append(svg);
    workflow.nodes.forEach((node, index) => {
      const el = document.createElement('div'); el.className = `workflow-node ${node.clientKey === selectedKey || selectedKeys.includes(node.clientKey) ? 'selected' : ''}`; el.dataset.clientKey = node.clientKey;
      el.style.left = `${Number(node.positionX ?? (24 + (index % 4) * 180))}px`; el.style.top = `${Number(node.positionY ?? (24 + Math.floor(index / 4) * 110))}px`;
      const title = document.createElement('strong'); title.textContent = node.label;
      const rate = document.createElement('small'); rate.textContent = node.estimatedCost;
      el.append(title, rate); this.canvas.append(el);
    });
    const estimate = workflow.estimate || { totals: [], unpricedNodeCount: 0 };
    const totals = (estimate.totals || []).map(total => `${total.amount} ${total.currency}`).join(' · ') || 'No priced nodes';
    const actuals = (workflow.resourceUsageTotals || []).map(total => `${total.amount} ${total.currency}`).join(' · ') || 'No usage recorded';
    this.summary.textContent = `Estimate: ${totals} · ${estimate.unpricedNodeCount || 0} unpriced node(s) · Actual usage: ${actuals}`;
  }
  renderProperties(node, onChange, onRateChange, onRefreshRate) {
    this.properties.replaceChildren(); const heading = document.createElement('h2'); heading.textContent = 'Node properties'; this.properties.append(heading);
    if (!node) { const empty = document.createElement('p'); empty.textContent = 'Select a node to edit it.'; this.properties.append(empty); return; }
    const title = this.input('Title', node.title || '', 'text', value => onChange({ title: value })); this.properties.append(title);
    const quantityUnit = node.rate?.unit === 'PER_HOUR' ? 'seconds' : node.rate?.unit === 'PER_TOKEN' ? 'tokens' : 'uses';
    const quantity = node.estimatedQuantity ?? (quantityUnit === 'uses' ? '1' : '');
    const estimate = this.input(`Estimated ${quantityUnit}`, quantity, 'number', value => onChange({ estimatedQuantity: value, estimatedQuantityUnit: quantityUnit }));
    estimate.querySelector('input').min = '0'; this.properties.append(estimate);
    const rate = document.createElement('div'); rate.className = 'readonly-rate';
    rate.textContent = node.rate ? `${node.rate.amount} ${node.rate.currency} ${node.rate.unit.toLowerCase().replace('_', ' ')}` : 'Rate not configured'; this.properties.append(rate);
    if (node.type.isQuanta) {
      if (node.rate?.version) { const version = document.createElement('small'); version.textContent = `Pinned standard rate version ${node.rate.version}`; this.properties.append(version); }
      const refresh = document.createElement('button'); refresh.textContent = 'Refresh standard rate'; refresh.addEventListener('click', onRefreshRate); this.properties.append(refresh);
    }
    if (!node.type.isQuanta && node.type.allowsCustomRate) {
      const field = this.input('Custom rate amount', node.rate?.source === 'custom' ? node.rate.amount : '', 'number', value => onRateChange({ amount: value, unit: node.rate?.unit || 'PER_USE', currency: node.rate?.currency || 'USD' }));
      field.querySelector('input').min = '0'; this.properties.append(field);
      const unit = document.createElement('select'); unit.setAttribute('aria-label', 'Rate unit');
      [['PER_USE','Per use'],['PER_TOKEN','Per token'],['PER_HOUR','Per hour']].forEach(([v,l]) => { const option=document.createElement('option');option.value=v;option.textContent=l;option.selected=node.rate?.unit===v;unit.append(option); });
      unit.addEventListener('change', () => onRateChange({ amount: field.querySelector('input').value, unit: unit.value, currency: node.rate?.currency || 'USD' })); this.properties.append(unit);
    }
    const cost = document.createElement('p'); cost.textContent = `Estimated cost: ${node.estimatedCost}`; this.properties.append(cost);
  }
  input(labelText, value, type, change) {
    const wrap = document.createElement('label'); wrap.className = 'property'; wrap.append(document.createTextNode(labelText));
    const input = document.createElement('input'); input.type = type; input.value = value; input.addEventListener('change', () => change(input.value)); wrap.append(input); return wrap;
  }
}
