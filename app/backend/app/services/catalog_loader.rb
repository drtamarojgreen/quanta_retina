require "yaml"

# Upserts the component catalog from db/catalog.yml, so existing databases pick up new
# components, metadata, and translations. Used by db:seed and by tests.
module CatalogLoader
  PATH = Rails.root.join("db/catalog.yml")

  def self.load!(path = PATH)
    YAML.load_file(path).each do |key, attributes|
      type = NodeType.find_or_initialize_by(key: key)
      is_quanta = key.start_with?("quanta_")
      translations = attributes.fetch("translations", {})
      type.assign_attributes(
        label: attributes.fetch("label"), description: attributes["description"],
        palette_group: attributes.fetch("palette_group"), resource_kind: attributes.fetch("resource_kind"),
        default_rate_unit: attributes["default_rate_unit"],
        label_translations: translations.transform_values { |t| t["label"] }.compact,
        description_translations: translations.transform_values { |t| t["description"] }.compact,
        is_quanta: is_quanta, allows_custom_rate: !is_quanta && attributes.fetch("resource_kind") != "annotation", active: true
      )
      type.save!
      restore_estimates(type) if type.saved_change_to_resource_kind? && !type.previously_new_record?
    end
  end

  # Elements store their estimates, and an annotation is never billed: when a type's kind
  # changes, its elements' stored estimates are recalculated to match.
  def self.restore_estimates(type)
    type.workflow_nodes.includes(:node_type, :standard_rate).find_each do |node|
      node.store_estimate
      node.update_columns(estimate_status: node.estimate_status, estimated_cost: node.estimated_cost, estimated_cost_currency: node.estimated_cost_currency)
    end
  end
end
