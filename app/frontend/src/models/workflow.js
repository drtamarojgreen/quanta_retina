import { WorkflowNode } from './workflow_node.js';

export class Workflow {
  constructor(data) { Object.assign(this, data); this.nodes = (data.nodes || []).map(node => new WorkflowNode(node)); this.connections ||= []; }
  upsertNode(node) { const i = this.nodes.findIndex(item => item.clientKey === node.clientKey); if (i < 0) this.nodes.push(node); else this.nodes[i] = node; }
  removeNode(clientKey) { this.nodes = this.nodes.filter(node => node.clientKey !== clientKey); }
}
