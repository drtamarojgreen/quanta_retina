module Types
  class ImportRateInput < BaseInputObject
    argument :amount, String, required: true
    argument :unit, String, required: true
    argument :currency, String, required: true
  end
end
