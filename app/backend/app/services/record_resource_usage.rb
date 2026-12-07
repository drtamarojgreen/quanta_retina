class RecordResourceUsage
  def self.call!(workflow_node:, execution_id:, quantity:, occurred_at:, idempotency_key:)
    node = workflow_node
    rate = node.effective_rate or raise ArgumentError, "rate is not configured"
    quantity = BigDecimal(quantity.to_s)
    raise ArgumentError, "quantity must be nonnegative" if quantity.negative?
    multiplier = rate[:unit] == "per_hour" ? quantity / BigDecimal("3600") : quantity
    cost = (BigDecimal(rate[:amount].to_s) * multiplier).round(6)
    ResourceUsage.create_or_find_by!(external_event_key: idempotency_key) do |usage|
      usage.workflow = node.workflow
      usage.workflow_node = node
      usage.execution_id = execution_id
      usage.rate_source = rate[:source]
      usage.standard_rate = rate[:record]
      usage.rate_amount = rate[:amount]
      usage.rate_unit = rate[:unit]
      usage.currency = rate[:currency]
      usage.quantity = quantity
      usage.cost_amount = cost
      usage.occurred_at = occurred_at
    end
  end
end
