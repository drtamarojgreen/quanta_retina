class AddProjectPlanning < ActiveRecord::Migration[7.1]
  CONNECTION_TYPES = %w[data_flow purple_dashed blue_flow green_flow orange_flow red_flow resource_sharing review].freeze

  def change
    change_table :node_types, bulk: true do |t|
      t.string :resource_kind, null: false, default: "agentic"
      t.string :palette_group, null: false, default: "Other"
      t.text :description
      t.string :default_rate_unit
    end
    add_check_constraint :node_types, "resource_kind IN ('agentic', 'human', 'annotation')", name: "node_types_resource_kind_check"
    add_check_constraint :node_types, "resource_kind <> 'annotation' OR (is_quanta = false AND allows_custom_rate = false)", name: "node_types_annotation_unpriced"
    add_check_constraint :node_types, "default_rate_unit IS NULL OR default_rate_unit IN ('per_hour', 'per_token', 'per_use')", name: "node_types_default_rate_unit_check"

    change_table :workflows, bulk: true do |t|
      t.text :description
      t.date :planned_start_on
      t.date :planned_end_on
    end
    add_check_constraint :workflows, "planned_start_on IS NULL OR planned_end_on IS NULL OR planned_end_on >= planned_start_on", name: "workflows_planned_dates_ordered"

    change_table :workflow_nodes, bulk: true do |t|
      t.date :planned_start_on
      t.date :planned_end_on
    end
    add_check_constraint :workflow_nodes, "(planned_start_on IS NULL) = (planned_end_on IS NULL)", name: "workflow_nodes_planned_dates_paired"
    add_check_constraint :workflow_nodes, "planned_end_on IS NULL OR planned_end_on >= planned_start_on", name: "workflow_nodes_planned_dates_ordered"

    add_check_constraint :workflow_connections, "connection_type IN (#{CONNECTION_TYPES.map { |type| "'#{type}'" }.join(', ')})", name: "workflow_connections_type_check"
    add_check_constraint :workflow_connections, "from_node_id <> to_node_id", name: "workflow_connections_no_self_loop"
  end
end
