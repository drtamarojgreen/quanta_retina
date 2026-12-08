# Each element keeps its own estimate, and each connection whether its dates conflict, so a
# project's totals are SQL sums over stored rows instead of re-pricing every element and
# re-checking every connection after each edit. They are recalculated when the element or
# connection is saved, and a connection is re-checked when one of its elements' dates change.
class StoreEstimatesAndConflicts < ActiveRecord::Migration[7.1]
  def up
    add_column :workflow_nodes, :estimate_status, :string, limit: 20, null: false, default: "MISSING_RATE"
    add_column :workflow_nodes, :estimated_cost, :decimal, precision: 26, scale: 6
    add_column :workflow_nodes, :estimated_cost_currency, :string, limit: 3
    add_column :workflow_connections, :in_conflict, :boolean, null: false, default: false
    add_index :workflow_connections, :workflow_id, where: "in_conflict", name: "index_workflow_connections_in_conflict"

    WorkflowNode.reset_column_information
    WorkflowConnection.reset_column_information
    WorkflowNode.includes(:node_type, :standard_rate).find_each do |node|
      estimate = NodeEstimateCalculator.call(node)
      node.update_columns(estimate_status: estimate.status, estimated_cost: estimate.cost, estimated_cost_currency: estimate.currency)
    end
    WorkflowConnection.includes(from_node: :node_type, to_node: :node_type).find_each do |connection|
      connection.update_column(:in_conflict, connection.schedule_conflict.present?)
    end
  end

  def down
    remove_index :workflow_connections, name: "index_workflow_connections_in_conflict"
    remove_column :workflow_connections, :in_conflict
    remove_column :workflow_nodes, :estimated_cost_currency
    remove_column :workflow_nodes, :estimated_cost
    remove_column :workflow_nodes, :estimate_status
  end
end
