module Types
  class ProjectChangesType < BaseObject
    graphql_name "ProjectChanges"
    description "What changed in a project after a revision, for an open designer to catch up"
    field :revision, Integer, null: false, description: "The project's revision now"
    field :activities, [ActivityType], null: false
    field :nodes, [WorkflowNodeType], null: false, description: "Changed elements as they are now"
    field :removed_node_ids, [ID], null: false
    field :connections, [WorkflowConnectionType], null: false, connection: false, description: "Changed connections as they are now"
    field :removed_connection_ids, [ID], null: false
    field :project_changed, Boolean, null: false, description: "The project's own fields, team, or exchange rates changed"
    field :reload, Boolean, null: false, description: "Too much changed (an import, or a long absence): reload the project"
  end
end
