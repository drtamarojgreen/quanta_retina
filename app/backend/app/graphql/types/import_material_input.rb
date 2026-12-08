module Types
  class ImportMaterialInput < BaseInputObject
    argument :title, String, required: false
    argument :description, String, required: false
    argument :unit_cost, String, required: false
    argument :currency, String, required: false
    argument :quantity, String, required: false
  end
end
