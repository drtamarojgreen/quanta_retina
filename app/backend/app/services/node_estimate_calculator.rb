require "bigdecimal"

class NodeEstimateCalculator
  Result = Struct.new(:quantity, :quantity_unit, :cost, :currency, :status, keyword_init: true)

  def self.call(node)
    return Result.new(status: "NOT_BILLABLE") if node.node_type&.annotation?

    rate = node.effective_rate
    return Result.new(status: "MISSING_RATE") unless rate

    quantity, quantity_unit = normalized_quantity(node, rate[:unit])
    return Result.new(currency: rate[:currency], status: "MISSING_QUANTITY") unless quantity

    factor = rate[:unit] == "per_hour" ? quantity / BigDecimal("3600") : quantity
    Result.new(quantity: quantity, quantity_unit: quantity_unit,
               cost: (BigDecimal(rate[:amount].to_s) * factor).round(6),
               currency: rate[:currency], status: "PRICED")
  end

  # Material costs of one element, by currency. Materials are priced whether or not the
  # element's own rate is configured.
  def self.material_pairs(node)
    return [] if node.node_type&.annotation?

    node.materials.map { |material| [material.currency, material.cost] }
  end

  def self.material_totals(node) = CurrencyTotals.sum(material_pairs(node))

  # Totals include both the elements' rate-based estimates and their materials; the material
  # share is also reported on its own. Priced/unpriced counts are about rates only.
  def self.workflow(nodes)
    results = nodes.map { |node| [node, call(node)] }.reject { |_node, result| result.status == "NOT_BILLABLE" }
    priced = results.select { |_node, result| result.status == "PRICED" }
    materials = results.flat_map { |node, _result| material_pairs(node) }
    { priced_node_count: priced.size,
      unpriced_node_count: results.size - priced.size,
      totals: CurrencyTotals.sum(priced.map { |_node, result| [result.currency, result.cost] } + materials),
      material_totals: CurrencyTotals.sum(materials) }
  end

  def self.normalized_quantity(node, unit)
    quantity = node.estimated_quantity
    return [BigDecimal("1"), "project"] if unit == "per_project" # a fixed fee, whatever the effort
    return [BigDecimal("1"), "uses"] if unit == "per_use" && quantity.nil?
    return [nil, nil] if quantity.nil?
    expected = { "per_hour" => "seconds", "per_token" => "tokens", "per_use" => "uses" }.fetch(unit)
    return [nil, nil] unless node.estimated_quantity_unit == expected
    [BigDecimal(quantity.to_s), expected]
  end
  private_class_method :normalized_quantity
end
