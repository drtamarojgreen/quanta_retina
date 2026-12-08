module Types
  class EstimateStatus < BaseEnum
    value "PRICED", value: "PRICED"
    value "MISSING_RATE", value: "MISSING_RATE"
    value "MISSING_QUANTITY", value: "MISSING_QUANTITY"
    value "NOT_BILLABLE", value: "NOT_BILLABLE", description: "Annotation elements such as text boxes and logos are never priced"
  end
end
