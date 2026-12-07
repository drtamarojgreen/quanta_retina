require "bigdecimal"

class NodeEstimateCalculator
  Result = Struct.new(:quantity, :quantity_unit, :cost, :currency, :status, keyword_init: true)

  def self.call(node)
    rate = node.effective_rate
    return Result.new(status: "MISSING_RATE") unless rate

    quantity, quantity_unit = normalized_quantity(node, rate[:unit])
    return Result.new(currency: rate[:currency], status: "MISSING_QUANTITY") unless quantity

    factor = rate[:unit] == "per_hour" ? quantity / BigDecimal("3600") : quantity
    Result.new(quantity: quantity, quantity_unit: quantity_unit,
               cost: (BigDecimal(rate[:amount].to_s) * factor).round(6),
               currency: rate[:currency], status: "PRICED")
  end

  def self.workflow(nodes)
    results = nodes.map { |node| [node, call(node)] }
    totals = results.select { |_node, result| result.status == "PRICED" }
                    .group_by { |_node, result| result.currency }
                    .map { |currency, rows| { currency: currency, amount: rows.sum { |_node, result| result.cost } } }
    { priced_node_count: results.count { |_node, result| result.status == "PRICED" },
      unpriced_node_count: results.count { |_node, result| result.status != "PRICED" }, totals: totals }
  end

  def self.normalized_quantity(node, unit)
    quantity = node.estimated_quantity
    return [BigDecimal("1"), "uses"] if unit == "per_use" && quantity.nil?
    return [nil, nil] if quantity.nil?
    expected = { "per_hour" => "seconds", "per_token" => "tokens", "per_use" => "uses" }.fetch(unit)
    return [nil, nil] unless node.estimated_quantity_unit == expected
    [BigDecimal(quantity.to_s), expected]
  end
  private_class_method :normalized_quantity
end
