module Types
  class ResourceKind < BaseEnum
    value "AGENTIC", value: "agentic", description: "An automated or AI system component"
    value "HUMAN", value: "human", description: "A person or role whose time is planned and costed"
    value "ANNOTATION", value: "annotation", description: "Canvas decoration such as text, logos, and visuals; never priced"
  end
end
