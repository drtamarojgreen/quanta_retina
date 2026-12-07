module Types
  class NodeTypeType < BaseObject
    graphql_name "NodeType"
    field :key, String, null: false
    field :label, String, null: false
    field :is_quanta, Boolean, null: false
    field :allows_custom_rate, Boolean, null: false
    field :current_standard_rate, RateType, null: true

    def current_standard_rate
      rate = object.current_standard_rate
      rate && { amount: rate.amount, unit: rate.unit, currency: rate.currency, source: "standard", version: rate.version, effective_at: rate.effective_at }
    end
  end
end
