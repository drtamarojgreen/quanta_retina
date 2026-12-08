# validates :currency, currency: true — an active ISO 4217 code such as USD, EUR, or JPY.
class CurrencyValidator < ActiveModel::EachValidator
  def validate_each(record, attribute, value)
    return if value.nil? && options[:allow_nil]

    record.errors.add(attribute, :unknown_currency, value: value) unless Currencies.known?(value)
  end
end
