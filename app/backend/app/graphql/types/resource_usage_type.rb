module Types
  class ResourceUsageType < BaseObject
    graphql_name "ResourceUsage"
    field :id, ID, null: false
    field :execution_id, ID, null: false
    field :rate_amount, Decimal, null: false
    field :rate_unit, RateUnit, null: false
    field :currency, String, null: false
    field :quantity, Decimal, null: false
    field :cost_amount, Decimal, null: false
    field :occurred_at, GraphQL::Types::ISO8601DateTime, null: false
  end
end
