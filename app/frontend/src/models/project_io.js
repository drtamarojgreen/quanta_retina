import { t } from '../i18n/i18n.js';
// Import and export in the static demo's workflow JSON format (docs/index.html), with
// planning fields so a project round-trips. Validation happens on the server, which
// imports a file all-or-nothing and reports every problem it finds.
const px = value => { const n = parseFloat(value); return Number.isFinite(n) ? n : null; };
const text = value => (value === null || value === undefined || value === '' ? undefined : String(value));

// Files from the static demo (no `project` block) were laid out for small title-only
// boxes; spread them out so designer cards fit, keeping the picture's shape.
export const LEGACY_LAYOUT_SCALE = 1.9;

export class ProjectFileError extends Error {
  constructor(message) { super(message); this.name = 'ProjectFileError'; }
}

// Turns a file's text into importWorkflow variables. Throws ProjectFileError when it is not a project file.
export function parseProjectJson(source, catalog) {
  let payload;
  try { payload = JSON.parse(source); } catch (error) { throw new ProjectFileError(t('import.not_json', { reason: error.message })); }
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.nodes)) throw new ProjectFileError(t('import.no_nodes'));
  const kinds = new Map(catalog.map(type => [type.key, type.resourceKind]));
  const legacy = !payload.project;
  const scale = legacy ? LEGACY_LAYOUT_SCALE : 1;
  // Readable lengths are scaled; unreadable ones are passed through so the server reports them.
  const scaled = value => {
    if (value === null || value === undefined || value === '') return undefined;
    return px(value) === null ? String(value) : String(Math.round(px(value) * scale));
  };

  const nodes = payload.nodes.map(node => {
    const annotation = kinds.get(node?.type) === 'ANNOTATION';
    const size = value => (legacy && !annotation ? undefined : scaled(value)); // demo box sizes don't fit designer cards
    const rate = node?.customRate;
    return clean({
      clientKey: String(node?.id ?? ''), typeKey: String(node?.type ?? ''), title: text(node?.title),
      positionX: scaled(node?.left) ?? '0', positionY: scaled(node?.top) ?? '0', width: size(node?.width), height: size(node?.height),
      plannedStartOn: text(node?.plannedStartOn), plannedEndOn: text(node?.plannedEndOn),
      estimatedQuantity: text(node?.estimatedQuantity), estimatedQuantityUnit: text(node?.estimatedQuantityUnit),
      customRate: rate ? { amount: String(rate.amount ?? ''), unit: String(rate.unit ?? ''), currency: String(rate.currency ?? '') } : undefined,
      materials: Array.isArray(node?.materials) ? node.materials.map(m => clean({
        title: text(m?.title), description: text(m?.description), unitCost: text(m?.unitCost), currency: text(m?.currency), quantity: text(m?.quantity)
      })) : undefined
    });
  });
  const connections = (Array.isArray(payload.connections) ? payload.connections : []).map(c => clean({
    from: String(c?.from ?? ''), to: String(c?.to ?? ''), type: text(c?.type), dependency: text(c?.dependency)
  }));
  const project = payload.project ? clean({
    name: text(payload.project.name), description: text(payload.project.description), currency: text(payload.project.currency),
    plannedStartOn: text(payload.project.plannedStartOn), plannedEndOn: text(payload.project.plannedEndOn),
    exchangeRates: Array.isArray(payload.project.exchangeRates) && payload.project.exchangeRates.length
      ? payload.project.exchangeRates.map(rate => ({ currency: String(rate?.currency ?? ''), rate: String(rate?.rate ?? '') })) : undefined
  }) : { name: t('import.default_name') };
  return { project, nodes, connections };
}

const clean = object => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));

export function exportProjectJson(project) {
  const byId = new Map(project.nodes.map(node => [node.id, node]));
  return JSON.stringify({
    project: { name: project.name, description: project.description ?? null, currency: project.currency ?? null, plannedStartOn: project.plannedStartOn ?? null, plannedEndOn: project.plannedEndOn ?? null,
      exchangeRates: (project.exchangeRates ?? []).map(rate => ({ currency: rate.currency, rate: rate.rate })) },
    nodes: project.nodes.map(node => ({
      id: node.clientKey, type: node.type.key, title: node.title ?? null,
      left: `${Number(node.positionX)}px`, top: `${Number(node.positionY)}px`,
      ...(node.width ? { width: `${Number(node.width)}px` } : {}), ...(node.height ? { height: `${Number(node.height)}px` } : {}),
      plannedStartOn: node.plannedStartOn ?? null, plannedEndOn: node.plannedEndOn ?? null,
      estimatedQuantity: node.estimatedQuantity ?? null, estimatedQuantityUnit: node.estimatedQuantityUnit ?? null,
      // Editable costs travel with the file; standard costs are re-resolved from the catalog on import.
      customRate: node.rate?.source === 'custom' ? { amount: node.rate.amount, unit: node.rate.unit, currency: node.rate.currency } : null,
      materials: (node.type.resourceKind === 'ANNOTATION' ? [] : node.materials ?? []).map(m => ({ title: m.title, description: m.description ?? null, unitCost: m.unitCost, currency: m.currency, quantity: m.quantity }))
    })),
    connections: project.connections.filter(c => byId.has(c.fromNodeId) && byId.has(c.toNodeId)).map(c => ({
      id: `conn-${byId.get(c.fromNodeId).clientKey}-${byId.get(c.toNodeId).clientKey}`,
      from: byId.get(c.fromNodeId).clientKey, to: byId.get(c.toNodeId).clientKey, type: c.type, dependency: c.dependency ?? 'CONCURRENT'
    }))
  }, null, 2);
}
