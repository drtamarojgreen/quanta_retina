module Types
  class TaskStatus < BaseEnum
    value "NOT_STARTED", value: "not_started"
    value "IN_PROGRESS", value: "in_progress"
    value "BLOCKED", value: "blocked"
    value "DONE", value: "done"
  end
end
