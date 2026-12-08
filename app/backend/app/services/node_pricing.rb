# Resolves an element's pricing when it is created or changes type. Later edits (moves,
# titles, dates) never re-pin a Quanta element; that takes an explicit standard-rate refresh.
module NodePricing
  def self.apply_for_type(node, type)
    if type.is_quanta?
      clear_custom_rate(node)
      node.standard_rate = type.current_standard_rate
    else
      node.standard_rate = nil
      clear_custom_rate(node) unless type.allows_custom_rate? && type.allowed_rate_units.include?(node.custom_rate_unit)
    end
  end

  def self.clear_custom_rate(node)
    node.custom_rate_amount = node.custom_rate_unit = node.custom_rate_currency = nil
  end
end
