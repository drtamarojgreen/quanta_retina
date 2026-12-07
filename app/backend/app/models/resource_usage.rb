class ResourceUsage < ApplicationRecord
  belongs_to :workflow
  belongs_to :workflow_node
  belongs_to :standard_rate, optional: true
  validates :rate_source, inclusion: { in: %w[standard custom] }
  validates :rate_unit, inclusion: { in: StandardRate::UNITS }
  validates :rate_amount, :quantity, :cost_amount, numericality: { greater_than_or_equal_to: 0 }
  validates :currency, format: { with: /\A[A-Z]{3}\z/ }
  validates :external_event_key, uniqueness: true, allow_nil: true
  validate :node_belongs_to_workflow

  private

  def node_belongs_to_workflow
    errors.add(:workflow_node, "must belong to workflow") if workflow_node && workflow_id != workflow_node.workflow_id
  end
end
