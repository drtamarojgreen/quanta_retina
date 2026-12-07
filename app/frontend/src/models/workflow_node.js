export class WorkflowNode {
  constructor(data) { Object.assign(this, data); }
  get label() { return this.title || this.type.label || this.type.key; }
  get estimatedCost() { return this.estimate?.status === 'PRICED' ? `${this.estimate.cost} ${this.estimate.currency}` : this.estimate?.status === 'MISSING_RATE' ? 'Rate not configured' : 'Estimate quantity required'; }
}
