module Types
  class NodeTypeType < BaseObject
    graphql_name "NodeType"
    field :key, String, null: false
    field :label, String, null: false, method: :localized_label, description: "In the request's language when translated"
    field :description, String, null: true, method: :localized_description
    field :resource_kind, ResourceKind, null: false
    field :palette_group, String, null: false
    field :is_quanta, Boolean, null: false, description: "Quanta components use administrator-published standard costs"
    field :allows_custom_rate, Boolean, null: false, description: "Whether project owners can set an editable cost"
    field :default_rate_unit, RateUnit, null: true
    field :allowed_rate_units, [RateUnit], null: false, description: "Units this component's cost can use (empty for annotations)"
    field :current_standard_rate, RateType, null: true

    def current_standard_rate
      rate = object.current_standard_rate
      rate && { amount: rate.amount, unit: rate.unit, currency: rate.currency, source: "standard", version: rate.version, effective_at: rate.effective_at }
    end
  end
end
