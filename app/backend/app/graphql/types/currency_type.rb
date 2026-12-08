module Types
  class CurrencyType < BaseObject
    graphql_name "Currency"
    description "An active ISO 4217 currency"
    field :code, String, null: false
    field :minor_units, Integer, null: false, description: "Digits after the decimal point (2 for USD, 0 for JPY, 3 for KWD)"
  end
end
