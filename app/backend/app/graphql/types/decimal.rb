require "bigdecimal"

module Types
  class Decimal < BaseScalar
    description "Exact decimal number represented as a string"
    def self.coerce_input(value, _context)
      return nil if value.nil?

      BigDecimal(value.to_s)
    rescue ArgumentError
      raise GraphQL::CoercionError, "must be a decimal number"
    end
    def self.coerce_result(value, _context) = BigDecimal(value.to_s).to_s("F")
  end
end
