module Types
  class CostScheduleType < BaseObject
    graphql_name "CostSchedule"
    description "Estimated cost of priced, scheduled elements spread evenly across their planned days"
    field :granularity, ScheduleGranularity, null: false
    field :periods, [CostSchedulePeriodType], null: false
    field :unscheduled_totals, [CurrencyTotalType], null: false, description: "Priced elements with no planned dates"
    field :unscheduled_node_count, Integer, null: false
    field :unscheduled_converted_total, CurrencyTotalType, null: true
  end
end
