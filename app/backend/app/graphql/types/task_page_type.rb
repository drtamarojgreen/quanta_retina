module Types
  class TaskPageType < BaseObject
    graphql_name "TaskPage"
    field :total_count, Integer, null: false
    field :tasks, [WorkflowNodeType], null: false
  end
end
