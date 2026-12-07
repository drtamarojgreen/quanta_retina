class CreateResourceManagement < ActiveRecord::Migration[7.1]
  def up
    enable_extension "pgcrypto" unless extension_enabled?("pgcrypto")

    create_table :users, id: :uuid do |t|
      t.string :email, null: false
      t.string :password_digest, null: false
      t.string :role, null: false, default: "member"
      t.timestamps
    end
    add_index :users, "lower(email)", unique: true, name: "index_users_on_lower_email"
    add_check_constraint :users, "role IN ('member', 'admin', 'executor')", name: "users_role_check"

    create_table :node_types, id: :uuid do |t|
      t.string :key, null: false
      t.string :label, null: false
      t.boolean :is_quanta, null: false, default: false
      t.boolean :allows_custom_rate, null: false, default: true
      t.boolean :active, null: false, default: true
      t.timestamps
    end
    add_index :node_types, :key, unique: true
    add_check_constraint :node_types, "(is_quanta = false OR allows_custom_rate = false)", name: "quanta_rates_are_standard"

    create_table :workflows, id: :uuid do |t|
      t.references :owner, type: :uuid, null: false, foreign_key: { to_table: :users }
      t.string :name, null: false
      t.string :currency, limit: 3, null: false, default: "USD"
      t.integer :lock_version, null: false, default: 0
      t.timestamps
    end
    add_check_constraint :workflows, "currency ~ '^[A-Z]{3}$'", name: "workflows_currency_check"

    create_table :standard_rates, id: :uuid do |t|
      t.references :node_type, type: :uuid, null: false, foreign_key: true
      t.integer :version, null: false
      t.decimal :amount, precision: 19, scale: 6, null: false
      t.string :unit, null: false
      t.string :currency, limit: 3, null: false
      t.datetime :effective_at, null: false
      t.references :published_by, type: :uuid, null: false, foreign_key: { to_table: :users }
      t.text :change_note
      t.timestamps
    end
    add_index :standard_rates, %i[node_type_id version], unique: true
    add_index :standard_rates, %i[node_type_id effective_at]
    add_check_constraint :standard_rates, "amount >= 0", name: "standard_rates_amount_nonnegative"
    add_check_constraint :standard_rates, "unit IN ('per_hour', 'per_token', 'per_use')", name: "standard_rates_unit_check"
    add_check_constraint :standard_rates, "currency ~ '^[A-Z]{3}$'", name: "standard_rates_currency_check"

    create_table :workflow_nodes, id: :uuid do |t|
      t.references :workflow, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :node_type, type: :uuid, null: false, foreign_key: true
      t.string :client_key, null: false
      t.string :title
      t.decimal :position_x, precision: 12, scale: 3, null: false, default: 0
      t.decimal :position_y, precision: 12, scale: 3, null: false, default: 0
      t.decimal :width, precision: 12, scale: 3
      t.decimal :height, precision: 12, scale: 3
      t.decimal :custom_rate_amount, precision: 19, scale: 6
      t.string :custom_rate_unit
      t.string :custom_rate_currency, limit: 3
      t.references :standard_rate, type: :uuid, foreign_key: true
      t.decimal :estimated_quantity, precision: 20, scale: 6
      t.string :estimated_quantity_unit
      t.jsonb :metadata, null: false, default: {}
      t.timestamps
    end
    add_index :workflow_nodes, %i[workflow_id client_key], unique: true
    add_index :workflow_nodes, %i[workflow_id node_type_id]
    add_check_constraint :workflow_nodes, "custom_rate_unit IS NULL OR custom_rate_unit IN ('per_hour', 'per_token', 'per_use')", name: "workflow_nodes_custom_unit_check"
    add_check_constraint :workflow_nodes, "(custom_rate_amount IS NULL AND custom_rate_unit IS NULL AND custom_rate_currency IS NULL) OR (custom_rate_amount IS NOT NULL AND custom_rate_unit IS NOT NULL AND custom_rate_currency IS NOT NULL)", name: "workflow_nodes_custom_rate_complete"
    add_check_constraint :workflow_nodes, "custom_rate_amount IS NULL OR custom_rate_amount >= 0", name: "workflow_nodes_custom_amount_nonnegative"
    add_check_constraint :workflow_nodes, "estimated_quantity IS NULL OR estimated_quantity >= 0", name: "workflow_nodes_quantity_nonnegative"
    add_check_constraint :workflow_nodes, "estimated_quantity_unit IS NULL OR estimated_quantity_unit IN ('seconds', 'tokens', 'uses')", name: "workflow_nodes_quantity_unit_check"
    add_check_constraint :workflow_nodes, "width IS NULL OR width > 0", name: "workflow_nodes_width_positive"
    add_check_constraint :workflow_nodes, "height IS NULL OR height > 0", name: "workflow_nodes_height_positive"
    add_check_constraint :workflow_nodes, "custom_rate_currency IS NULL OR custom_rate_currency ~ '^[A-Z]{3}$'", name: "workflow_nodes_custom_currency_check"

    create_table :workflow_connections, id: :uuid do |t|
      t.references :workflow, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :from_node, type: :uuid, null: false, foreign_key: { to_table: :workflow_nodes, on_delete: :cascade }
      t.references :to_node, type: :uuid, null: false, foreign_key: { to_table: :workflow_nodes, on_delete: :cascade }
      t.string :connection_type, null: false
      t.timestamps
    end
    add_index :workflow_connections, %i[workflow_id from_node_id to_node_id], unique: true, name: "index_workflow_connections_on_endpoints"

    create_table :resource_usages, id: :uuid do |t|
      t.references :workflow, type: :uuid, null: false, foreign_key: true
      t.references :workflow_node, type: :uuid, null: false, foreign_key: true
      t.uuid :execution_id, null: false
      t.string :rate_source, null: false
      t.references :standard_rate, type: :uuid, foreign_key: true
      t.decimal :rate_amount, precision: 19, scale: 6, null: false
      t.string :rate_unit, null: false
      t.string :currency, limit: 3, null: false
      t.decimal :quantity, precision: 20, scale: 6, null: false
      t.decimal :cost_amount, precision: 19, scale: 6, null: false
      t.datetime :occurred_at, null: false
      t.string :external_event_key
      t.timestamps
    end
    add_index :resource_usages, :external_event_key, unique: true, where: "external_event_key IS NOT NULL"
    add_index :resource_usages, %i[workflow_id occurred_at]
    add_index :resource_usages, %i[workflow_node_id occurred_at]
    add_check_constraint :resource_usages, "rate_source IN ('standard', 'custom')", name: "resource_usages_source_check"
    add_check_constraint :resource_usages, "rate_unit IN ('per_hour', 'per_token', 'per_use')", name: "resource_usages_unit_check"
    add_check_constraint :resource_usages, "rate_amount >= 0 AND quantity >= 0 AND cost_amount >= 0", name: "resource_usages_nonnegative"
    add_check_constraint :resource_usages, "currency ~ '^[A-Z]{3}$'", name: "resource_usages_currency_check"

    execute <<~SQL
      CREATE FUNCTION prevent_standard_rate_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'published standard rates are immutable';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER standard_rates_immutable
      BEFORE UPDATE OR DELETE ON standard_rates
      FOR EACH ROW EXECUTE FUNCTION prevent_standard_rate_mutation();

      CREATE FUNCTION require_quanta_standard_rate() RETURNS trigger AS $$
      DECLARE is_quanta_node boolean;
      BEGIN
        SELECT is_quanta INTO is_quanta_node FROM node_types WHERE id = NEW.node_type_id;
        IF NOT COALESCE(is_quanta_node, false) THEN
          RAISE EXCEPTION 'standard rates can only be published for Quanta node types';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER standard_rates_quanta_guard
      BEFORE INSERT OR UPDATE OF node_type_id ON standard_rates
      FOR EACH ROW EXECUTE FUNCTION require_quanta_standard_rate();

      CREATE FUNCTION validate_workflow_node_rate() RETURNS trigger AS $$
      DECLARE is_quanta_node boolean; custom_allowed boolean; rate_node_type uuid;
      BEGIN
        SELECT is_quanta, allows_custom_rate INTO is_quanta_node, custom_allowed FROM node_types WHERE id = NEW.node_type_id;
        IF NEW.custom_rate_amount IS NOT NULL AND (is_quanta_node OR NOT custom_allowed) THEN
          RAISE EXCEPTION 'custom rate is forbidden for this node type';
        END IF;
        IF NEW.standard_rate_id IS NOT NULL THEN
          SELECT node_type_id INTO rate_node_type FROM standard_rates WHERE id = NEW.standard_rate_id;
          IF NOT is_quanta_node OR rate_node_type IS DISTINCT FROM NEW.node_type_id THEN
            RAISE EXCEPTION 'standard rate must belong to the Quanta node type';
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER workflow_nodes_rate_guard
      BEFORE INSERT OR UPDATE OF node_type_id, custom_rate_amount, custom_rate_unit, custom_rate_currency, standard_rate_id ON workflow_nodes
      FOR EACH ROW EXECUTE FUNCTION validate_workflow_node_rate();

      CREATE FUNCTION validate_workflow_connection_endpoints() RETURNS trigger AS $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM workflow_nodes WHERE id = NEW.from_node_id AND workflow_id = NEW.workflow_id)
          OR NOT EXISTS (SELECT 1 FROM workflow_nodes WHERE id = NEW.to_node_id AND workflow_id = NEW.workflow_id) THEN
          RAISE EXCEPTION 'connection endpoints must belong to workflow';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER workflow_connections_endpoint_guard
      BEFORE INSERT OR UPDATE OF workflow_id, from_node_id, to_node_id ON workflow_connections
      FOR EACH ROW EXECUTE FUNCTION validate_workflow_connection_endpoints();

      CREATE FUNCTION validate_resource_usage_workflow() RETURNS trigger AS $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM workflow_nodes WHERE id = NEW.workflow_node_id AND workflow_id = NEW.workflow_id) THEN
          RAISE EXCEPTION 'usage node must belong to workflow';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER resource_usages_workflow_guard
      BEFORE INSERT ON resource_usages
      FOR EACH ROW EXECUTE FUNCTION validate_resource_usage_workflow();

      CREATE FUNCTION prevent_resource_usage_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'resource usage ledger rows are append-only';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER resource_usages_append_only
      BEFORE UPDATE OR DELETE ON resource_usages
      FOR EACH ROW EXECUTE FUNCTION prevent_resource_usage_mutation();
    SQL
  end

  def down
    execute "DROP TRIGGER IF EXISTS resource_usages_append_only ON resource_usages"
    execute "DROP TRIGGER IF EXISTS resource_usages_workflow_guard ON resource_usages"
    execute "DROP TRIGGER IF EXISTS workflow_connections_endpoint_guard ON workflow_connections"
    execute "DROP TRIGGER IF EXISTS workflow_nodes_rate_guard ON workflow_nodes"
    execute "DROP TRIGGER IF EXISTS standard_rates_immutable ON standard_rates"
    execute "DROP TRIGGER IF EXISTS standard_rates_quanta_guard ON standard_rates"
    execute "DROP FUNCTION IF EXISTS prevent_resource_usage_mutation()"
    execute "DROP FUNCTION IF EXISTS validate_resource_usage_workflow()"
    execute "DROP FUNCTION IF EXISTS validate_workflow_connection_endpoints()"
    execute "DROP FUNCTION IF EXISTS validate_workflow_node_rate()"
    execute "DROP FUNCTION IF EXISTS prevent_standard_rate_mutation()"
    execute "DROP FUNCTION IF EXISTS require_quanta_standard_rate()"
    drop_table :resource_usages
    drop_table :workflow_connections
    drop_table :workflow_nodes
    drop_table :standard_rates
    drop_table :workflows
    drop_table :node_types
    drop_table :users
  end
end
