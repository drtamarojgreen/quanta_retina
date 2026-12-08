module Types
  class ScheduleGranularity < BaseEnum
    value "MONTH", value: "month"
    value "WEEK", value: "week", description: "Calendar weeks starting on Monday"
  end
end
