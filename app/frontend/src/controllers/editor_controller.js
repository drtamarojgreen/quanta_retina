import { ApiClient } from '../models/api_client.js';
import { Workflow } from '../models/workflow.js';
import { WorkflowNode } from '../models/workflow_node.js';
import { EditorView } from '../views/editor_view.js';

const api = new ApiClient(); const view = new EditorView();
let catalog = []; let workflow = null; let selectedKey = null; let selectedKeys = []; let user = null;
const nodeFields = 'id clientKey title positionX positionY width height estimatedQuantity estimatedQuantityUnit type { key label isQuanta allowsCustomRate } rate { amount unit currency source version } estimate { quantity quantityUnit cost currency status }';
const workflowFields = `id name currency lockVersion nodes { ${nodeFields} } connections { id fromNodeId toNodeId type } estimate { pricedNodeCount unpricedNodeCount totals { currency amount } } resourceUsageTotals { currency amount }`;

function message(text) { let el = document.querySelector('#message'); if (!el) { el = document.createElement('p'); el.id = 'message'; document.querySelector('header').after(el); } el.textContent = text; }
function render() { if (!workflow) return; view.renderWorkflow(workflow, selectedKey, selectedKeys); view.renderProperties(workflow.nodes.find(n => n.clientKey === selectedKey), updateSelected, setRate, refreshRate); document.querySelector('#connect-nodes').disabled = selectedKeys.length !== 2; }
async function refresh() { const data = await api.graphql(`query { nodeTypes { key label isQuanta allowsCustomRate currentStandardRate { amount unit currency version } } workflows { id name } }`); catalog = data.nodeTypes; view.renderPalette(catalog); const select = document.querySelector('#workflow-list'); select.replaceChildren(new Option('Choose workflow', ''), ...data.workflows.map(item => new Option(item.name, item.id))); }
async function loadWorkflow(id) { const data = await api.graphql(`query($id: ID!) { workflow(id: $id) { ${workflowFields} } }`, { id }); workflow = new Workflow(data.workflow); document.querySelector('#workflow-label').textContent = workflow.name; document.querySelector('#save-workflow').disabled = false; selectedKey = null; render(); }
async function createWorkflow(name) { const data = await api.graphql(`mutation($name: String!, $currency: String!) { saveWorkflow(name: $name, currency: $currency) { ${workflowFields} } }`, { name, currency: 'USD' }); workflow = new Workflow(data.saveWorkflow); document.querySelector('#workflow-label').textContent = workflow.name; document.querySelector('#save-workflow').disabled = false; render(); }
async function addNode(typeKey, positionX, positionY) {
  if (!workflow) return message('Create a workflow before adding nodes.');
  const type = catalog.find(entry => entry.key === typeKey); if (!type) return;
  const clientKey = `node-${crypto.randomUUID()}`;
  try { await persistNode(new WorkflowNode({ clientKey, title: type.label, type, positionX, positionY })); selectedKey = clientKey; render(); }
  catch (error) { message(error.message); }
}
function addAdminRateForm() {
  if (document.querySelector('#admin-rate-form')) return;
  const form = document.createElement('form'); form.id = 'admin-rate-form'; form.className = 'admin-rate-form';
  form.innerHTML = '<strong>Admin: publish standard rate</strong><select name="type" required></select><input name="amount" type="number" min="0" step="0.000001" placeholder="Amount" required><select name="unit"><option value="PER_USE">Per use</option><option value="PER_TOKEN">Per token</option><option value="PER_HOUR">Per hour</option></select><input name="currency" value="USD" maxlength="3" aria-label="Currency" required><input name="effectiveAt" type="datetime-local" required><button>Publish version</button>';
  const typeSelect = form.querySelector('[name="type"]'); catalog.filter(item => item.isQuanta).forEach(item => typeSelect.add(new Option(item.label, item.key)));
  const date = new Date(Date.now() + 60_000); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); form.elements.effectiveAt.value = date.toISOString().slice(0, 16);
  form.addEventListener('submit', async event => {
    event.preventDefault(); const data = new FormData(form);
    try {
      await api.graphql(`mutation($nodeTypeKey: String!, $amount: Decimal!, $unit: RateUnit!, $currency: String!, $effectiveAt: ISO8601DateTime!) { publishStandardRate(nodeTypeKey: $nodeTypeKey, amount: $amount, unit: $unit, currency: $currency, effectiveAt: $effectiveAt) { amount unit currency version } }`, {
        nodeTypeKey: data.get('type'), amount: data.get('amount'), unit: data.get('unit'), currency: data.get('currency').toUpperCase(), effectiveAt: new Date(data.get('effectiveAt')).toISOString()
      });
      message('Standard rate version published. Nodes created after its effective time will use it; existing nodes keep their pinned rate.'); await refresh();
    } catch (error) { message(error.message); }
  });
  document.querySelector('header').after(form);
}
async function persistNode(node, patch = {}) {
  const next = { ...node, ...patch };
  const data = await api.graphql(`mutation($workflowId: ID!, $nodeId: ID, $clientKey: String!, $typeKey: String!, $title: String, $positionX: Decimal, $positionY: Decimal, $width: Decimal, $height: Decimal, $estimatedQuantity: Decimal, $estimatedQuantityUnit: String) { upsertWorkflowNode(workflowId: $workflowId, nodeId: $nodeId, clientKey: $clientKey, typeKey: $typeKey, title: $title, positionX: $positionX, positionY: $positionY, width: $width, height: $height, estimatedQuantity: $estimatedQuantity, estimatedQuantityUnit: $estimatedQuantityUnit) { ${nodeFields} } }`, {
    workflowId: workflow.id, nodeId: node.id, clientKey: node.clientKey, typeKey: node.type.key, title: next.title,
    positionX: String(next.positionX || 0), positionY: String(next.positionY || 0), width: next.width ? String(next.width) : null,
    height: next.height ? String(next.height) : null, estimatedQuantity: next.estimatedQuantity === '' ? null : next.estimatedQuantity,
    estimatedQuantityUnit: next.estimatedQuantityUnit || null
  });
  workflow.upsertNode(new WorkflowNode(data.upsertWorkflowNode)); render();
}
async function updateSelected(patch) { const node = workflow?.nodes.find(item => item.clientKey === selectedKey); if (node) await persistNode(node, patch); }
async function setRate(rate) { const node = workflow?.nodes.find(item => item.clientKey === selectedKey); if (!node || !rate.amount) return; const data = await api.graphql(`mutation($workflowId: ID!, $nodeId: ID!, $amount: Decimal!, $unit: RateUnit!, $currency: String!) { setWorkflowNodeCustomRate(workflowId: $workflowId, nodeId: $nodeId, amount: $amount, unit: $unit, currency: $currency) { ${nodeFields} } }`, { workflowId: workflow.id, nodeId: node.id, amount: rate.amount, unit: rate.unit, currency: rate.currency }); workflow.upsertNode(new WorkflowNode(data.setWorkflowNodeCustomRate)); render(); }
async function refreshRate() { const node = workflow?.nodes.find(item => item.clientKey === selectedKey); if (!node) return; const data = await api.graphql(`mutation($workflowId: ID!, $nodeId: ID!) { refreshStandardRate(workflowId: $workflowId, nodeId: $nodeId) { ${nodeFields} } }`, { workflowId: workflow.id, nodeId: node.id }); workflow.upsertNode(new WorkflowNode(data.refreshStandardRate)); await loadWorkflow(workflow.id); }

document.querySelector('#session').innerHTML = '<form id="login-form"><input name="email" type="email" placeholder="Email" required><input name="password" type="password" placeholder="Password" required><button name="action" value="login">Sign in</button><button name="action" value="signup">Create account</button></form>';
document.querySelector('#session').addEventListener('submit', async event => { if (!event.target.matches('#login-form')) return; event.preventDefault(); const form = new FormData(event.target); try { user = form.get('action') === 'signup' ? await api.signup(form.get('email'), form.get('password')) : await api.login(form.get('email'), form.get('password')); document.querySelector('#session').replaceChildren(document.createTextNode(`Signed in as ${user.email} (${user.role})`)); if (user.role === 'admin') addAdminRateForm(); await refresh(); } catch (error) { message(error.message); } });
document.querySelector('#workflow-list').addEventListener('change', async event => { if (event.target.value) try { await loadWorkflow(event.target.value); } catch (error) { message(error.message); } });
document.querySelector('#import-workflow').addEventListener('change', async event => {
  if (!workflow) { message('Create a workflow before importing nodes.'); event.target.value = ''; return; }
  try {
    const payload = JSON.parse(await event.target.files[0].text()); const ids = new Map();
    for (const node of payload.nodes || []) {
      const type = catalog.find(item => item.key === node.type); if (!type) continue;
      const result = await api.graphql(`mutation($workflowId: ID!, $clientKey: String!, $typeKey: String!, $title: String, $positionX: Decimal, $positionY: Decimal, $width: Decimal, $height: Decimal) { upsertWorkflowNode(workflowId: $workflowId, clientKey: $clientKey, typeKey: $typeKey, title: $title, positionX: $positionX, positionY: $positionY, width: $width, height: $height) { ${nodeFields} } }`, { workflowId: workflow.id, clientKey: node.id, typeKey: type.key, title: node.title, positionX: String(parseFloat(node.left) || 0), positionY: String(parseFloat(node.top) || 0), width: node.width ? String(parseFloat(node.width)) : null, height: node.height ? String(parseFloat(node.height)) : null });
      workflow.upsertNode(new WorkflowNode(result.upsertWorkflowNode)); ids.set(node.id, result.upsertWorkflowNode.id);
    }
    for (const connection of payload.connections || []) {
      if (!ids.has(connection.from) || !ids.has(connection.to)) continue;
      const result = await api.graphql(`mutation($workflowId: ID!, $fromNodeId: ID!, $toNodeId: ID!, $type: String!) { createWorkflowConnection(workflowId: $workflowId, fromNodeId: $fromNodeId, toNodeId: $toNodeId, type: $type) { id fromNodeId toNodeId type } }`, { workflowId: workflow.id, fromNodeId: ids.get(connection.from), toNodeId: ids.get(connection.to), type: connection.type || 'data_flow' });
      workflow.connections.push(result.createWorkflowConnection);
    }
    await loadWorkflow(workflow.id); message('Workflow JSON imported.');
  } catch (error) { message(`Import failed: ${error.message}`); }
  event.target.value = '';
});
document.querySelector('#workflow-form').addEventListener('submit', async event => { event.preventDefault(); if (!user) return message('Sign in first.'); try { await createWorkflow(new FormData(event.currentTarget).get('name')); } catch (error) { message(error.message); } });
document.querySelector('#save-workflow').addEventListener('click', async () => { if (workflow) try { await loadWorkflow(workflow.id); } catch (error) { message(error.message); } });
document.querySelector('#palette').addEventListener('click', event => { const item = event.target.closest('[data-type-key]'); if (item) { const offset = 30 + (workflow?.nodes.length || 0) * 24; addNode(item.dataset.typeKey, offset, offset); } });
document.querySelector('#palette').addEventListener('dragstart', event => { const item = event.target.closest('[data-type-key]'); if (item) event.dataTransfer.setData('text/plain', item.dataset.typeKey); });
document.querySelector('#canvas').addEventListener('dragover', event => event.preventDefault());
document.querySelector('#canvas').addEventListener('drop', event => { event.preventDefault(); const typeKey = event.dataTransfer.getData('text/plain'); const canvas = event.currentTarget; const rect = canvas.getBoundingClientRect(); if (typeKey) addNode(typeKey, event.clientX - rect.left + canvas.scrollLeft, event.clientY - rect.top + canvas.scrollTop); });
document.querySelector('#canvas').addEventListener('click', event => { const node = event.target.closest('[data-client-key]'); if (node) { selectedKey = node.dataset.clientKey; if (event.ctrlKey || event.metaKey) selectedKeys = selectedKeys.includes(node.dataset.clientKey) ? selectedKeys.filter(key => key !== node.dataset.clientKey) : [...selectedKeys, node.dataset.clientKey].slice(-2); render(); } });
document.querySelector('#canvas').addEventListener('dblclick', async event => { const node = event.target.closest('[data-client-key]'); if (!node) return; const model = workflow.nodes.find(item => item.clientKey === node.dataset.clientKey); const title = model.label; const next = prompt('Node title', title); if (next !== null) try { await persistNode(model, { title: next }); } catch (error) { message(error.message); } });
document.querySelector('#canvas').addEventListener('pointerdown', event => { const el = event.target.closest('[data-client-key]'); if (!el) return; const origin = { x: event.clientX, y: event.clientY, left: el.offsetLeft, top: el.offsetTop }; const move = e => { el.style.left = `${origin.left + e.clientX - origin.x}px`; el.style.top = `${origin.top + e.clientY - origin.y}px`; }; const up = async () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); const model = workflow.nodes.find(item => item.clientKey === el.dataset.clientKey); try { await persistNode(model, { positionX: el.offsetLeft, positionY: el.offsetTop }); } catch (error) { message(error.message); } }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: true }); });
document.querySelector('#connect-nodes').addEventListener('click', async () => { if (selectedKeys.length !== 2) return; const [from, to] = selectedKeys.map(key => workflow.nodes.find(node => node.clientKey === key)); try { const data = await api.graphql(`mutation($workflowId: ID!, $fromNodeId: ID!, $toNodeId: ID!, $type: String!) { createWorkflowConnection(workflowId: $workflowId, fromNodeId: $fromNodeId, toNodeId: $toNodeId, type: $type) { id fromNodeId toNodeId type } }`, { workflowId: workflow.id, fromNodeId: from.id, toNodeId: to.id, type: 'data_flow' }); workflow.connections.push(data.createWorkflowConnection); selectedKeys = []; render(); } catch (error) { message(error.message); } });
