module Types
  class WorkflowNodeType < BaseObject
    graphql_name "WorkflowNode"
    field :id, ID, null: false
    field :client_key, String, null: false
    field :type, NodeTypeType, null: false, method: :node_type
    field :title, String, null: true
    field :position_x, Decimal, null: false
    field :position_y, Decimal, null: false
    field :width, Decimal, null: true
    field :height, Decimal, null: true
    field :estimated_quantity, Decimal, null: true
    field :estimated_quantity_unit, String, null: true
    field :rate, RateType, null: true
    field :estimate, NodeEstimateType, null: false

    def rate = object.effective_rate
    def estimate = NodeEstimateCalculator.call(object).to_h
  end
end
