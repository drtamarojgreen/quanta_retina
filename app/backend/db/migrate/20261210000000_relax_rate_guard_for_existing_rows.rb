# The person/agent rate-unit rules now apply only when a row is inserted or its unit or type
# changes, matching the model, so editing an older element's amount is never refused.
class RelaxRateGuardForExistingRows < ActiveRecord::Migration[7.1]
  def up = execute(function(changed_only: true))
  def down = execute(function(changed_only: false))

  private

  def function(changed_only:)
    guard = changed_only ? "TG_OP = 'INSERT' OR NEW.custom_rate_unit IS DISTINCT FROM OLD.custom_rate_unit OR NEW.node_type_id IS DISTINCT FROM OLD.node_type_id" : "TRUE"
    <<~SQL
      CREATE OR REPLACE FUNCTION validate_workflow_node_rate() RETURNS trigger AS $$
      DECLARE is_quanta_node boolean; custom_allowed boolean; kind text; rate_node_type uuid;
      BEGIN
        SELECT is_quanta, allows_custom_rate, resource_kind INTO is_quanta_node, custom_allowed, kind FROM node_types WHERE id = NEW.node_type_id;
        IF NEW.custom_rate_amount IS NOT NULL AND (is_quanta_node OR NOT custom_allowed) THEN
          RAISE EXCEPTION 'custom rate is forbidden for this node type';
        END IF;
        IF #{guard} THEN
          IF NEW.custom_rate_unit = 'per_project' AND kind IS DISTINCT FROM 'human' THEN
            RAISE EXCEPTION 'only human resources can be charged per project';
          END IF;
          IF kind = 'human' AND NEW.custom_rate_unit IS NOT NULL AND NEW.custom_rate_unit NOT IN ('per_hour', 'per_project') THEN
            RAISE EXCEPTION 'human resources are charged per hour or per project';
          END IF;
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
    SQL
  end
end
