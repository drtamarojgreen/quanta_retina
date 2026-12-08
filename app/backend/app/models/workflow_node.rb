class WorkflowNode < ApplicationRecord
  belongs_to :workflow
  belongs_to :node_type
  belongs_to :standard_rate, optional: true
  belongs_to :assignee, class_name: "User", optional: true
  has_and_belongs_to_many :tags, join_table: :workflow_node_tags

  TASK_STATUSES = %w[not_started in_progress blocked done].freeze
  TASK_PRIORITIES = %w[low normal high urgent].freeze
  has_many :workflow_connections_from, class_name: "WorkflowConnection", foreign_key: :from_node_id, dependent: :destroy
  has_many :workflow_connections_to, class_name: "WorkflowConnection", foreign_key: :to_node_id, dependent: :destroy
  has_many :resource_usages, dependent: :restrict_with_exception
  has_many :materials, -> { order(:position, :created_at) }, class_name: "WorkflowNodeMaterial", inverse_of: :workflow_node, dependent: :destroy

  # Set by callers that have already ensured client keys are unique (an import), to skip a
  # query per element.
  attr_accessor :uniqueness_checked

  validates :client_key, presence: true
  validates :task_status, inclusion: { in: TASK_STATUSES }
  validates :task_priority, inclusion: { in: TASK_PRIORITIES }
  validates :notes, length: { maximum: 10_000 }
  validate :assignee_can_open_project, if: -> { assignee_id.present? && will_save_change_to_assignee_id? }
  validate :annotations_are_not_tasks, if: -> { node_type&.annotation? }
  validates :client_key, uniqueness: { scope: :workflow_id }, unless: :uniqueness_checked
  validates :custom_rate_unit, inclusion: { in: RateUnits::ALL }, allow_nil: true
  validates :custom_rate_amount, numericality: { greater_than_or_equal_to: 0 }, allow_nil: true
  # Bounds mirror the numeric(12,3) / numeric(20,6) columns and their checks, so bad values
  # are reported as validation errors rather than database exceptions.
  validates :position_x, :position_y, numericality: { greater_than: -1e9, less_than: 1e9 }
  validates :width, :height, numericality: { greater_than: 0, less_than: 1e9 }, allow_nil: true
  validates :estimated_quantity, numericality: { greater_than_or_equal_to: 0, less_than: 1e14 }, allow_nil: true
  validates :estimated_quantity_unit, inclusion: { in: %w[seconds tokens uses] }, allow_nil: true
  validates :custom_rate_currency, currency: { allow_nil: true }
  validate :custom_rate_allowed_and_complete
  validates_planning_dates :planned_start_on, :planned_end_on
  validate :planned_dates_paired_and_ordered
  validate :annotation_has_no_materials, if: -> { persisted? && node_type_id_changed? }
  # Checked when the cost or type changes, so older elements stay editable.
  validate :custom_rate_unit_allowed_for_kind, if: -> { custom_rate_unit.present? && (custom_rate_unit_changed? || node_type_id_changed?) }

  # The element's own estimate is stored on its row (see db/migrate/…store_estimates_and_conflicts),
  # so project totals are sums over rows. The import inserts without callbacks and calls this itself.
  before_save :store_estimate
  # A connection's conflict depends on both elements' dates, so moving one re-checks its connections.
  after_update :recheck_connections, if: -> { saved_change_to_planned_start_on? || saved_change_to_planned_end_on? }

  def billable? = node_type&.billable?

  def store_estimate
    estimate = NodeEstimateCalculator.call(self)
    self.estimate_status = estimate.status
    self.estimated_cost = estimate.cost
    self.estimated_cost_currency = estimate.currency
  end

  def effective_rate
    return { amount: custom_rate_amount, unit: custom_rate_unit, currency: custom_rate_currency, source: "custom", version: nil } if custom_rate_amount.present?
    rate = standard_rate
    rate && { amount: rate.amount, unit: rate.unit, currency: rate.currency, source: "standard", version: rate.version, record: rate }
  end

  private

  def assignee_can_open_project
    errors.add(:assignee, :cannot_open_project) unless workflow&.role_for(assignee)
  end

  # Text boxes, logos, and visuals are not work: they carry no status, priority, or assignee.
  def annotations_are_not_tasks
    errors.add(:base, :annotations_are_not_tasks) if task_status != "not_started" || task_priority != "normal" || assignee_id.present?
  end

  def recheck_connections
    WorkflowConnection.where(workflow_id: workflow_id).where("from_node_id = :id OR to_node_id = :id", id: id)
                      .includes(from_node: :node_type, to_node: :node_type).each do |connection|
      flag = connection.schedule_conflict.present?
      connection.update_column(:in_conflict, flag) unless flag == connection.in_conflict
    end
  end

  # Annotations are never costed, so an element with materials cannot become one.
  def annotation_has_no_materials
    errors.add(:node_type, :annotation_with_materials) if node_type&.annotation? && materials.exists?
  end

  def custom_rate_unit_allowed_for_kind
    return if node_type.nil? || node_type.allowed_rate_units.include?(custom_rate_unit)
    return errors.add(:custom_rate_unit, :people_rate_units) if node_type.human?

    errors.add(:custom_rate_unit, :rate_unit_unavailable, unit: custom_rate_unit.humanize, type: node_type.localized_label)
  end

  def planned_dates_paired_and_ordered
    return if planned_start_on.nil? && planned_end_on.nil?
    return errors.add(:base, :planned_dates_unpaired) if planned_start_on.nil? || planned_end_on.nil?

    errors.add(:planned_end_on, :on_or_after_planned_start) if planned_end_on < planned_start_on
  end

  def custom_rate_allowed_and_complete
    values = [custom_rate_amount, custom_rate_unit, custom_rate_currency]
    return if values.all?(&:blank?)
    errors.add(:base, :custom_rate_incomplete) if values.any?(&:blank?)
    errors.add(:base, :standard_rates_only) if node_type&.is_quanta? || (node_type && !node_type.allows_custom_rate?)
  end
end
