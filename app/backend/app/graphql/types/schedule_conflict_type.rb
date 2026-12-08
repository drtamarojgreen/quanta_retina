module Types
  class ScheduleConflictType < BaseObject
    graphql_name "ScheduleConflict"
    field :connection_id, ID, null: false
    field :message, String, null: false
  end
end
