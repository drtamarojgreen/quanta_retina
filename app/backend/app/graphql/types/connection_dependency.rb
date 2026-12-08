module Types
  class ConnectionDependency < BaseEnum
    value "FINISH_TO_START", value: "finish_to_start", description: "The source must finish before the target starts"
    value "CONCURRENT", value: "concurrent", description: "The source and target run at the same time"
  end
end
