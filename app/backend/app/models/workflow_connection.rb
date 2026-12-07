class WorkflowConnection < ApplicationRecord
  belongs_to :workflow
  belongs_to :from_node, class_name: "WorkflowNode"
  belongs_to :to_node, class_name: "WorkflowNode"
  validates :connection_type, presence: true
  validate :endpoints_belong_to_workflow

  private

  def endpoints_belong_to_workflow
    errors.add(:from_node, "must belong to workflow") if from_node && from_node.workflow_id != workflow_id
    errors.add(:to_node, "must belong to workflow") if to_node && to_node.workflow_id != workflow_id
  end
end
