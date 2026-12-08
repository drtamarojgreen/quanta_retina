class ResourceUsage < ApplicationRecord
  belongs_to :workflow
  belongs_to :workflow_node
  belongs_to :standard_rate, optional: true
  validates :rate_source, inclusion: { in: %w[standard custom] }
  validates :rate_unit, inclusion: { in: RateUnits::ALL }
  validates :rate_amount, :quantity, :cost_amount, numericality: { greater_than_or_equal_to: 0 }
  validates :currency, currency: true
  validate :node_belongs_to_workflow

  private

  def node_belongs_to_workflow
    errors.add(:workflow_node, :must_belong_to_workflow) if workflow_node && workflow_id != workflow_node.workflow_id
  end
end
