module Types
  class CurrencyTotalType < BaseObject
    graphql_name "CurrencyTotal"
    field :currency, String, null: false
    field :amount, Decimal, null: false
  end
end
