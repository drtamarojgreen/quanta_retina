module Types
  class WorkflowConnectionType < BaseObject
    graphql_name "WorkflowConnection"
    field :id, ID, null: false
    field :from_node_id, ID, null: false
    field :to_node_id, ID, null: false
    field :type, String, null: false, method: :connection_type
  end
end
