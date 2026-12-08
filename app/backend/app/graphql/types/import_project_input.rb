module Types
  class ImportProjectInput < BaseInputObject
    argument :name, String, required: false
    argument :description, String, required: false
    argument :currency, String, required: false
    argument :planned_start_on, String, required: false
    argument :planned_end_on, String, required: false
    argument :exchange_rates, [ImportExchangeRateInput], required: false
  end
end
