module Types
  class WorkflowType < BaseObject
    graphql_name "Workflow"
    field :id, ID, null: false
    field :name, String, null: false
    field :currency, String, null: false
    field :lock_version, Integer, null: false
    field :nodes, [WorkflowNodeType], null: false
    field :connections, [WorkflowConnectionType], null: false
    field :estimate, WorkflowEstimateType, null: false
    field :resource_usage_totals, [CurrencyTotalType], null: false
    def nodes = object.workflow_nodes.includes(:node_type, :standard_rate)
    def connections = object.workflow_connections
    def estimate = object.estimate
    def resource_usage_totals
      object.resource_usages.group(:currency).sum(:cost_amount).map { |currency, amount| { currency: currency, amount: amount } }
    end
  end
end
