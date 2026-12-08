require "bigdecimal"

# Sums [currency, amount] pairs into [{ currency:, amount: }] rows, sorted by currency.
# Currencies are never converted or mixed.
module CurrencyTotals
  def self.sum(pairs)
    pairs.group_by(&:first).sort.map { |currency, rows| { currency: currency, amount: rows.sum(BigDecimal("0"), &:last) } }
  end
end
