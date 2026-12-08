module Types
  class ImportExchangeRateInput < BaseInputObject
    argument :currency, String, required: true
    argument :rate, String, required: true
  end
end
