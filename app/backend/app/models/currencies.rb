require "bigdecimal"

# Active ISO 4217 currencies and their minor units, from config/currencies.yml.
module Currencies
  MINOR_UNITS = YAML.safe_load_file(Rails.root.join("config/currencies.yml")).transform_values(&:to_i).freeze
  CODES = MINOR_UNITS.keys.freeze

  def self.known?(code) = MINOR_UNITS.key?(code.to_s)

  def self.minor_units(code) = MINOR_UNITS.fetch(code.to_s, 2)

  # Rounds to the currency's smallest unit (cents, yen, fils), half away from zero.
  def self.round(amount, code) = BigDecimal(amount.to_s).round(minor_units(code), BigDecimal::ROUND_HALF_UP)
end
