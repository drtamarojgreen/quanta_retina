# One change to a project, numbered by the project's revision: the activity feed, and what a
# teammate's open designer asks for to catch up (Workflow#changes_since).
class WorkflowActivity < ApplicationRecord
  ACTIONS = %w[created updated removed].freeze
  SUBJECTS = %w[project element connection exchange_rate import team].freeze

  belongs_to :workflow
  belongs_to :actor, class_name: "User", optional: true

  validates :action, inclusion: { in: ACTIONS }
  validates :subject_type, inclusion: { in: SUBJECTS }
end
