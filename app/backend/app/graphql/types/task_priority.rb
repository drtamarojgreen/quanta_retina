module Types
  class TaskPriority < BaseEnum
    value "LOW", value: "low"
    value "NORMAL", value: "normal"
    value "HIGH", value: "high"
    value "URGENT", value: "urgent"
  end
end
