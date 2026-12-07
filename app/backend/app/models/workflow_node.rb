class WorkflowNode < ApplicationRecord
  belongs_to :workflow
  belongs_to :node_type
  belongs_to :standard_rate, optional: true
  has_many :workflow_connections_from, class_name: "WorkflowConnection", foreign_key: :from_node_id, dependent: :destroy
  has_many :workflow_connections_to, class_name: "WorkflowConnection", foreign_key: :to_node_id, dependent: :destroy
  has_many :resource_usages, dependent: :restrict_with_exception

  validates :client_key, presence: true, uniqueness: { scope: :workflow_id }
  validates :custom_rate_unit, inclusion: { in: StandardRate::UNITS }, allow_nil: true
  validates :custom_rate_amount, numericality: { greater_than_or_equal_to: 0 }, allow_nil: true
  validates :estimated_quantity, numericality: { greater_than_or_equal_to: 0 }, allow_nil: true
  validates :estimated_quantity_unit, inclusion: { in: %w[seconds tokens uses] }, allow_nil: true
  validates :custom_rate_currency, format: { with: /\A[A-Z]{3}\z/ }, allow_nil: true
  validate :custom_rate_allowed_and_complete

  def effective_rate
    return { amount: custom_rate_amount, unit: custom_rate_unit, currency: custom_rate_currency, source: "custom", version: nil } if custom_rate_amount.present?
    rate = standard_rate
    rate && { amount: rate.amount, unit: rate.unit, currency: rate.currency, source: "standard", version: rate.version, record: rate }
  end

  private

  def custom_rate_allowed_and_complete
    values = [custom_rate_amount, custom_rate_unit, custom_rate_currency]
    return if values.all?(&:blank?)
    errors.add(:base, "Custom rate fields must all be set") if values.any?(&:blank?)
    errors.add(:base, "This node type uses administrator-managed standard rates") if node_type&.is_quanta? || (node_type && !node_type.allows_custom_rate?)
  end
end
