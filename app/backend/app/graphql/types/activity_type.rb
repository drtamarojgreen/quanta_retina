module Types
  class ActivityType < BaseObject
    graphql_name "Activity"
    description "One change to a project"
    field :id, ID, null: false
    field :revision, Integer, null: false
    field :action, String, null: false, description: "created, updated, or removed"
    field :subject_type, String, null: false, description: "project, element, connection, exchange_rate, import, or team"
    field :subject_id, ID, null: true
    field :subject_label, String, null: true
    field :actor, UserType, null: true, description: "Null once the person's account is gone"
    field :created_at, GraphQL::Types::ISO8601DateTime, null: false
  end
end
