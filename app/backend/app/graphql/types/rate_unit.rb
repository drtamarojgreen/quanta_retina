module Types
  class RateUnit < BaseEnum
    value "PER_HOUR", value: "per_hour"
    value "PER_TOKEN", value: "per_token"
    value "PER_USE", value: "per_use"
    value "PER_PROJECT", value: "per_project", description: "A fixed fee for the whole project; human resources only"
  end
end
