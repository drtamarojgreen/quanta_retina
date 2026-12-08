module Types
  class WorkflowConnectionType < BaseObject
    graphql_name "WorkflowConnection"
    field :id, ID, null: false
    field :from_node_id, ID, null: false
    field :to_node_id, ID, null: false
    field :type, String, null: false, method: :connection_type
    field :dependency, ConnectionDependency, null: false
    field :schedule_conflict, String, null: true, description: "Why the planned dates break this dependency, if they do"
    field :workflow, WorkflowType, null: false, description: "The project, for its totals as of this change"

    # Worded only for connections flagged as in conflict.
    def schedule_conflict = object.in_conflict ? object.schedule_conflict : nil
  end
end
