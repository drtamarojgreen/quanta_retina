class AddProjectFeesAndDependencies < ActiveRecord::Migration[7.1]
  ALL_UNITS = "('per_hour', 'per_token', 'per_use', 'per_project')".freeze
  STANDARD_UNITS = "('per_hour', 'per_token', 'per_use')".freeze

  def up
    # People can be charged a fixed fee for the whole project, as well as by the hour.
    replace_check :workflow_nodes, "workflow_nodes_custom_unit_check", "custom_rate_unit IS NULL OR custom_rate_unit IN #{ALL_UNITS}"
    replace_check :node_types, "node_types_default_rate_unit_check", "default_rate_unit IS NULL OR default_rate_unit IN #{ALL_UNITS}"
    replace_check :resource_usages, "resource_usages_unit_check", "rate_unit IN #{ALL_UNITS}"
    execute rate_guard(<<~SQL)
      IF NEW.custom_rate_unit = 'per_project' AND kind IS DISTINCT FROM 'human' THEN
        RAISE EXCEPTION 'only human resources can be charged per project';
      END IF;
      IF kind = 'human' AND NEW.custom_rate_unit IS NOT NULL AND NEW.custom_rate_unit NOT IN ('per_hour', 'per_project') THEN
        RAISE EXCEPTION 'human resources are charged per hour or per project';
      END IF;
    SQL

    # Whether the source must finish before the target starts, or they run concurrently.
    add_column :workflow_connections, :dependency, :string, null: false, default: "concurrent"
    add_check_constraint :workflow_connections, "dependency IN ('finish_to_start', 'concurrent')", name: "workflow_connections_dependency_check"
  end

  def down
    remove_check_constraint :workflow_connections, name: "workflow_connections_dependency_check"
    remove_column :workflow_connections, :dependency
    execute rate_guard("")
    replace_check :resource_usages, "resource_usages_unit_check", "rate_unit IN #{STANDARD_UNITS}"
    replace_check :node_types, "node_types_default_rate_unit_check", "default_rate_unit IS NULL OR default_rate_unit IN #{STANDARD_UNITS}"
    replace_check :workflow_nodes, "workflow_nodes_custom_unit_check", "custom_rate_unit IS NULL OR custom_rate_unit IN #{STANDARD_UNITS}"
  end

  private

  def replace_check(table, name, expression)
    remove_check_constraint table, name: name
    add_check_constraint table, expression, name: name
  end

  def rate_guard(extra_rules)
    <<~SQL
      CREATE OR REPLACE FUNCTION validate_workflow_node_rate() RETURNS trigger AS $$
      DECLARE is_quanta_node boolean; custom_allowed boolean; kind text; rate_node_type uuid;
      BEGIN
        SELECT is_quanta, allows_custom_rate, resource_kind INTO is_quanta_node, custom_allowed, kind FROM node_types WHERE id = NEW.node_type_id;
        IF NEW.custom_rate_amount IS NOT NULL AND (is_quanta_node OR NOT custom_allowed) THEN
          RAISE EXCEPTION 'custom rate is forbidden for this node type';
        END IF;
        #{extra_rules}
        IF NEW.standard_rate_id IS NOT NULL THEN
          SELECT node_type_id INTO rate_node_type FROM standard_rates WHERE id = NEW.standard_rate_id;
          IF NOT is_quanta_node OR rate_node_type IS DISTINCT FROM NEW.node_type_id THEN
            RAISE EXCEPTION 'standard rate must belong to the Quanta node type';
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    SQL
  end
end
