require "bigdecimal"

# Spreads each scheduled element's costs evenly across the calendar days of its planned
# window, then totals them by month or week (weeks start on Monday). Costs are split into
# categories: the element's own rate-based estimate (agentic or human, by its kind) and its
# materials. Costed elements without planned dates are reported as unscheduled.
class ProjectCostSchedule
  GRANULARITIES = %w[month week].freeze
  # Planned dates span at most 2000-2099 (100 years), so a monthly schedule always fits;
  # a weekly one is capped to keep responses reasonable.
  MAX_PERIODS = { "month" => 1200, "week" => 520 }.freeze

  Period = Struct.new(:starts_on, :ends_on, :totals, :category_totals, :converted_total, :converted_category_totals, keyword_init: true)
  Result = Struct.new(:granularity, :periods, :unscheduled_totals, :unscheduled_node_count, :unscheduled_converted_total, keyword_init: true)

  def self.call(workflow, granularity: "month") = new(workflow, granularity).call

  def initialize(workflow, granularity)
    raise ArgumentError, I18n.t("schedule.granularity_unknown", allowed: GRANULARITIES.join(", ")) unless GRANULARITIES.include?(granularity)

    @workflow = workflow
    @granularity = granularity
  end

  def call
    costed = @workflow.priced_nodes.filter_map do |node|
      costs = costs_of(node)
      [node, costs] if costs.any?
    end
    scheduled, unscheduled = costed.partition { |node, _costs| node.planned_start_on && node.planned_end_on }

    unscheduled_totals = CurrencyTotals.sum(unscheduled.flat_map { |_node, costs| costs.map { |_category, currency, amount| [currency, amount] } })
    Result.new(
      granularity: @granularity,
      periods: build_periods(scheduled),
      unscheduled_totals: unscheduled_totals,
      unscheduled_node_count: unscheduled.size,
      unscheduled_converted_total: @workflow.conversion.total(unscheduled_totals)
    )
  end

  private

  # [category, currency, amount] for the element's rate-based estimate and each material.
  def costs_of(node)
    return [] if node.node_type.annotation?

    estimate = NodeEstimateCalculator.call(node)
    costs = estimate.status == "PRICED" ? [[node.node_type.resource_kind, estimate.currency, estimate.cost]] : []
    costs + NodeEstimateCalculator.material_pairs(node).map { |currency, amount| ["material", currency, amount] }
  end

  def build_periods(scheduled)
    range = schedule_range(scheduled)
    return [] unless range

    starts = period_starts(*range)
    raise ArgumentError, I18n.t("schedule.too_many_periods", max: max_periods, granularity: @granularity) if starts.size > max_periods

    # buckets[period_start][[category, currency]] => amount
    buckets = Hash.new { |hash, key| hash[key] = Hash.new(BigDecimal("0")) }
    scheduled.each do |node, costs|
      costs.each do |category, currency, cost|
        allocate(node.planned_start_on, node.planned_end_on, cost).each do |period_start, amount|
          buckets[period_start][[category, currency]] += amount
        end
      end
    end

    starts.map do |period_start|
      by_category = buckets[period_start]
      totals = CurrencyTotals.sum(by_category.map { |(_category, currency), amount| [currency, amount] })
      category_totals = by_category.sort.map { |(category, currency), amount| { category: category, currency: currency, amount: amount } }
      Period.new(starts_on: period_start, ends_on: period_end(period_start), totals: totals, category_totals: category_totals,
                 converted_total: @workflow.conversion.total(totals), converted_category_totals: @workflow.conversion.category_totals(category_totals))
    end
  end

  # Covers the project window and every scheduled element, whichever is wider.
  def schedule_range(scheduled)
    dates = scheduled.flat_map { |node, _estimate| [node.planned_start_on, node.planned_end_on] }
    dates += [@workflow.planned_start_on, @workflow.planned_end_on].compact
    dates.empty? ? nil : [dates.min, dates.max]
  end

  def max_periods = MAX_PERIODS.fetch(@granularity)

  # Allocates cost by days of overlap. Shares are rounded down and the last period takes the
  # remainder, so the parts sum to the cost exactly and none is ever negative.
  def allocate(starts_on, ends_on, cost)
    total_days = (ends_on - starts_on).to_i + 1
    shares = period_starts(starts_on, ends_on).map do |period_start|
      overlap = ([period_end(period_start), ends_on].min - [period_start, starts_on].max).to_i + 1
      [period_start, (cost * overlap / total_days).round(6, BigDecimal::ROUND_DOWN)]
    end
    shares[-1][1] += cost - shares.sum { |_start, amount| amount }
    shares
  end

  def period_starts(from, to)
    current = period_start(from)
    starts = []
    while current <= to
      starts << current
      current = @granularity == "month" ? current.next_month : current + 7
      break if starts.size > max_periods
    end
    starts
  end

  def period_start(date) = @granularity == "month" ? date.beginning_of_month : date.beginning_of_week(:monday)

  def period_end(start) = @granularity == "month" ? start.end_of_month : start + 6

end
