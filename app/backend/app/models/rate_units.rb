# Rate units and which kinds of component may use them.
module RateUnits
  STANDARD = %w[per_hour per_token per_use].freeze          # administrator-published (Quanta)
  ALL = (STANDARD + %w[per_project]).freeze                  # any editable cost
  HUMAN = %w[per_hour per_project].freeze                    # people: by the hour or a project fee
  AGENTIC = STANDARD

  def self.allowed_for(node_type)
    return [] if node_type.nil? || node_type.annotation?
    return STANDARD if node_type.is_quanta?

    node_type.resource_kind == "human" ? HUMAN : AGENTIC
  end
end
