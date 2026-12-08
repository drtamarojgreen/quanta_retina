module Types
  # Values arrive as strings and are validated per element, so one bad value is reported
  # precisely instead of rejecting the request as a whole.
  class ImportNodeInput < BaseInputObject
    argument :client_key, String, required: true
    argument :type_key, String, required: true
    argument :title, String, required: false
    %i[position_x position_y width height estimated_quantity estimated_quantity_unit planned_start_on planned_end_on].each do |name|
      argument name, String, required: false
    end
    argument :custom_rate, ImportRateInput, required: false
    argument :materials, [ImportMaterialInput], required: false
  end
end
