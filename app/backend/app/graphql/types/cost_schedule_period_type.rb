module Types
  class CostSchedulePeriodType < BaseObject
    graphql_name "CostSchedulePeriod"
    field :starts_on, GraphQL::Types::ISO8601Date, null: false
    field :ends_on, GraphQL::Types::ISO8601Date, null: false
    field :totals, [CurrencyTotalType], null: false
    field :category_totals, [CategoryTotalType], null: false, description: "Totals split into agentic, human, and material costs"
    field :converted_total, CurrencyTotalType, null: true, description: "The period in the project's currency; null while a currency has no exchange rate"
    field :converted_category_totals, [CategoryTotalType], null: true
  end
end
