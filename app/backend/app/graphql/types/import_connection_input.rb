module Types
  class ImportConnectionInput < BaseInputObject
    argument :from, String, required: true
    argument :to, String, required: true
    argument :type, String, required: false
    argument :dependency, String, required: false
  end
end
