class Workflow < ApplicationRecord
  belongs_to :owner, class_name: "User"
  has_many :workflow_nodes, dependent: :destroy
  has_many :workflow_connections, dependent: :destroy
  has_many :resource_usages

  validates :name, presence: true
  validates :currency, format: { with: /\A[A-Z]{3}\z/ }

  def estimate
    NodeEstimateCalculator.workflow(workflow_nodes.includes(:node_type, :standard_rate))
  end
end
