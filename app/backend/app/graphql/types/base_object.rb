require "bigdecimal"

module Types
  class BaseObject < GraphQL::Schema::Object; end
  class BaseInputObject < GraphQL::Schema::InputObject; end
  class BaseEnum < GraphQL::Schema::Enum; end
  class BaseScalar < GraphQL::Schema::Scalar; end

  class Decimal < BaseScalar
    description "Exact decimal number represented as a string"
    def self.coerce_input(value, _context)
      BigDecimal(value.to_s)
    rescue ArgumentError
      raise GraphQL::CoercionError, "must be a decimal number"
    end
    def self.coerce_result(value, _context) = BigDecimal(value.to_s).to_s("F")
  end

  class RateUnit < BaseEnum
    value "PER_HOUR", value: "per_hour"
    value "PER_TOKEN", value: "per_token"
    value "PER_USE", value: "per_use"
  end

  class EstimateStatus < BaseEnum
    value "PRICED", value: "PRICED"
    value "MISSING_RATE", value: "MISSING_RATE"
    value "MISSING_QUANTITY", value: "MISSING_QUANTITY"
  end
end
