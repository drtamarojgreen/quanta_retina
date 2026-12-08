module Types
  class WorkflowEstimateType < BaseObject
    graphql_name "WorkflowEstimate"
    field :priced_node_count, Integer, null: false
    field :unpriced_node_count, Integer, null: false
    field :totals, [CurrencyTotalType], null: false, description: "Rate-based estimates plus materials"
    field :material_totals, [CurrencyTotalType], null: false, description: "The materials' share of the totals"
    field :currency, String, null: false, description: "The project's currency"
    field :converted_total, CurrencyTotalType, null: true, description: "The totals in the project's currency; null while a currency has no exchange rate"
    field :converted_material_total, CurrencyTotalType, null: true
    field :missing_exchange_rates, [String], null: false, description: "Currencies in the totals with no exchange rate"
  end
end
