module Types
  class CostCategory < BaseEnum
    value "AGENTIC", value: "agentic", description: "Agentic components' own rate-based costs"
    value "HUMAN", value: "human", description: "People's hourly or per-project costs"
    value "MATERIAL", value: "material", description: "Material resources attached to any element"
  end
end
