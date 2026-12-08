class RecordResourceUsage
  def self.call!(workflow_node:, execution_id:, quantity:, occurred_at:, idempotency_key:)
    node = workflow_node
    rate = node.effective_rate or raise ArgumentError, I18n.t("rates.not_configured")
    quantity = BigDecimal(quantity.to_s)
    raise ArgumentError, I18n.t("rates.quantity_negative") if quantity.negative?
    existing = ResourceUsage.find_by(external_event_key: idempotency_key)
    return existing if existing

    ResourceUsage.transaction do
      # Serialise usage for a per-project fee so concurrent events cannot both fit under the cap.
      if rate[:unit] == "per_project"
        node.lock!
        check_project_fee!(node, quantity)
      end
      record!(node, rate, quantity, execution_id, occurred_at, idempotency_key)
    end
  end

  def self.record!(node, rate, quantity, execution_id, occurred_at, idempotency_key)
    multiplier = rate[:unit] == "per_hour" ? quantity / BigDecimal("3600") : quantity
    cost = (BigDecimal(rate[:amount].to_s) * multiplier).round(6)

    # The unique index on external_event_key makes concurrent retries converge on one row.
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

  # For a per-project fee, quantity is the share of the fee being billed (1 = the whole fee,
  # 0.5 = a milestone). Across the ledger a node can never be billed more than its fee.
  def self.check_project_fee!(node, quantity)
    raise ArgumentError, I18n.t("rates.project_fee_share") unless quantity.positive? && quantity <= 1

    billed = node.resource_usages.where(rate_unit: "per_project").sum(:quantity)
    raise ArgumentError, I18n.t("rates.project_fee_exceeded", billed: billed.to_s("F")) if billed + quantity > 1
  end
  private_class_method :check_project_fee!, :record!
end
