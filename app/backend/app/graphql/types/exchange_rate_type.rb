module Types
  class ExchangeRateType < BaseObject
    graphql_name "ExchangeRate"
    description "One unit of currency is worth rate units of the project's currency"
    field :currency, String, null: false
    field :rate, Decimal, null: false
  end
end
