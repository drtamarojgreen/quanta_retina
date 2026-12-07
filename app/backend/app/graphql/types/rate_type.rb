module Types
  class RateType < BaseObject
    field :amount, Decimal, null: false
    field :unit, RateUnit, null: false
    field :currency, String, null: false
    field :source, String, null: false
    field :version, Integer, null: true
    field :effective_at, GraphQL::Types::ISO8601DateTime, null: true
  end
end
