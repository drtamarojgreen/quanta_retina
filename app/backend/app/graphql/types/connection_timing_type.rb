module Types
  class ConnectionTimingType < BaseObject
    graphql_name "ConnectionTiming"
    description "Whether a connection's planned dates break its timing, and why"
    field :connection_id, ID, null: false
    field :schedule_conflict, String, null: true, description: "Null when the dates fit the timing"
  end
end
