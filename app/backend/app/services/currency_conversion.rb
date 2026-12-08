require "bigdecimal"

# Expresses amounts in several currencies in a project's own currency, using the exchange
# rates the project defines. A total that needs a rate the project lacks is nil, never a
# partial sum: mixing converted and unconverted amounts would understate the cost.
class CurrencyConversion
  attr_reader :currency

  def initialize(workflow, rates = workflow.exchange_rates)
    @currency = workflow.currency
    @rates = rates.to_h { |rate| [rate.currency, BigDecimal(rate.rate.to_s)] }
    @rates[@currency] = BigDecimal("1")
  end

  def convertible?(currency) = @rates.key?(currency)

  # Currencies among the rows that have no rate, sorted.
  def missing(rows) = rows.map { |row| row[:currency] }.uniq.reject { |code| convertible?(code) }.sort

  # [{ currency:, amount: }] → { currency: project currency, amount: } or nil.
  def total(rows)
    return nil unless missing(rows).empty?

    { currency: @currency, amount: rows.sum(BigDecimal("0")) { |row| convert(row[:amount], row[:currency]) }.round(6) }
  end

  # [{ category:, currency:, amount: }] → the same per category in the project currency, or nil.
  def category_totals(rows)
    return nil unless missing(rows).empty?

    rows.group_by { |row| row[:category] }.sort.map do |category, group|
      { category: category, currency: @currency, amount: group.sum(BigDecimal("0")) { |row| convert(row[:amount], row[:currency]) }.round(6) }
    end
  end

  private

  def convert(amount, currency) = BigDecimal(amount.to_s) * @rates.fetch(currency)
end
