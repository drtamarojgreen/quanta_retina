module Types
  class NodeEstimateType < BaseObject
    graphql_name "NodeEstimate"
    field :quantity, Decimal, null: true
    field :quantity_unit, String, null: true
    field :cost, Decimal, null: true
    field :currency, String, null: true
    field :status, EstimateStatus, null: false
  end
end
