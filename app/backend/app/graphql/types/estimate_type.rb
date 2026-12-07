module Types
  class NodeEstimateType < BaseObject
    field :quantity, Decimal, null: true
    field :quantity_unit, String, null: true
    field :cost, Decimal, null: true
    field :currency, String, null: true
    field :status, EstimateStatus, null: false
  end

  class CurrencyTotalType < BaseObject
    field :currency, String, null: false
    field :amount, Decimal, null: false
  end

  class WorkflowEstimateType < BaseObject
    field :priced_node_count, Integer, null: false
    field :unpriced_node_count, Integer, null: false
    field :totals, [CurrencyTotalType], null: false
  end
end
