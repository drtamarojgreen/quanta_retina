# Material resources (equipment, licences, consumables) attached to a project element,
# each with a unit cost and quantity.
class CreateWorkflowNodeMaterials < ActiveRecord::Migration[7.1]
  def up
    create_table :workflow_node_materials, id: :uuid do |t|
      t.references :workflow_node, type: :uuid, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.string :title, null: false
      t.text :description
      t.decimal :unit_cost, precision: 19, scale: 6, null: false
      t.string :currency, limit: 3, null: false, default: "USD"
      t.decimal :quantity, precision: 20, scale: 6, null: false, default: 1
      t.integer :position, null: false, default: 0
      t.timestamps
    end
    add_index :workflow_node_materials, %i[workflow_node_id position]
    add_check_constraint :workflow_node_materials, "unit_cost >= 0", name: "materials_unit_cost_nonnegative"
    add_check_constraint :workflow_node_materials, "quantity >= 0", name: "materials_quantity_nonnegative"
    add_check_constraint :workflow_node_materials, "currency ~ '^[A-Z]{3}$'", name: "materials_currency_check"
    add_check_constraint :workflow_node_materials, "length(btrim(title)) > 0", name: "materials_title_present"

    execute <<~SQL
      CREATE FUNCTION require_billable_material_node() RETURNS trigger AS $$
      DECLARE kind text;
      BEGIN
        SELECT node_types.resource_kind INTO kind FROM workflow_nodes JOIN node_types ON node_types.id = workflow_nodes.node_type_id
          WHERE workflow_nodes.id = NEW.workflow_node_id;
        IF kind = 'annotation' THEN
          RAISE EXCEPTION 'annotations cannot carry materials';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER workflow_node_materials_billable_guard
      BEFORE INSERT OR UPDATE OF workflow_node_id ON workflow_node_materials
      FOR EACH ROW EXECUTE FUNCTION require_billable_material_node();
    SQL
  end

  def down
    execute "DROP TRIGGER IF EXISTS workflow_node_materials_billable_guard ON workflow_node_materials"
    execute "DROP FUNCTION IF EXISTS require_billable_material_node()"
    drop_table :workflow_node_materials
  end
end
