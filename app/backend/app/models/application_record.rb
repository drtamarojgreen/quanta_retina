class ApplicationRecord < ActiveRecord::Base
  primary_abstract_class

  # Planned dates must be plausible; this catches year typos such as 2206 for 2026.
  PLANNING_DATE_RANGE = (Date.new(2000, 1, 1)..Date.new(2099, 12, 31)).freeze

  def self.validates_planning_dates(*attributes)
    attributes.each do |attribute|
      validates attribute, inclusion: { in: PLANNING_DATE_RANGE, message: :planning_year_range }, allow_nil: true
    end
  end
end
