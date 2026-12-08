class WorkflowConnection < ApplicationRecord
  TYPES = %w[data_flow purple_dashed blue_flow green_flow orange_flow red_flow resource_sharing review].freeze
  # finish_to_start: the source must finish before the target starts. concurrent: they run at the same time.
  DEPENDENCIES = %w[finish_to_start concurrent].freeze

  belongs_to :workflow
  belongs_to :from_node, class_name: "WorkflowNode"
  belongs_to :to_node, class_name: "WorkflowNode"

  validates :connection_type, inclusion: { in: TYPES }
  validates :dependency, inclusion: { in: DEPENDENCIES }
  attr_accessor :uniqueness_checked # see WorkflowNode#uniqueness_checked

  validates :to_node_id, uniqueness: { scope: %i[workflow_id from_node_id], message: :already_connected_from_node }, unless: :uniqueness_checked
  validate :endpoints_belong_to_workflow
  validate :not_a_self_loop
  validate :no_finish_to_start_cycle, if: :finish_to_start?

  # A caller saving many connections at once (an import) can share one successor graph,
  # { from_node_id => [to_node_id, ...] } of the finish-before edges already saved, so each
  # check walks memory instead of reloading every edge: O(reachable) rather than O(edges).
  attr_writer :finish_before_successors

  # Whether the dates break the timing is stored (in_conflict), so a project's conflicts are a
  # query for flagged rows; the message is worded when it is read, in the reader's language.
  before_save :store_conflict

  def finish_to_start? = dependency == "finish_to_start"

  def store_conflict
    self.in_conflict = schedule_conflict.present?
  end

  # Why the two elements' planned dates break this dependency, or nil. Dates are inclusive
  # days, so a successor may start the day after its predecessor ends, at the earliest.
  def schedule_conflict
    from, to = from_node, to_node
    return nil unless from&.planned_start_on && to&.planned_start_on

    if finish_to_start?
      return nil if to.planned_start_on > from.planned_end_on

      I18n.t("schedule.starts_before_finish", to: label(to), starts: to.planned_start_on.iso8601, from: label(from), ends: from.planned_end_on.iso8601)
    else
      return nil if from.planned_start_on <= to.planned_end_on && to.planned_start_on <= from.planned_end_on

      I18n.t("schedule.concurrent_without_overlap", from: label(from), to: label(to))
    end
  end

  def self.finish_before_successors(workflow, except: nil)
    edges = workflow.workflow_connections.where(dependency: "finish_to_start").where.not(id: except).pluck(:from_node_id, :to_node_id)
    edges.each_with_object(Hash.new { |hash, key| hash[key] = [] }) { |(from, to), graph| graph[from] << to }
  end

  private

  def label(node) = node.title.presence || node.node_type&.localized_label || I18n.t("schedule.element")

  def endpoints_belong_to_workflow
    errors.add(:from_node, :must_belong_to_workflow) if from_node && from_node.workflow_id != workflow_id
    errors.add(:to_node, :must_belong_to_workflow) if to_node && to_node.workflow_id != workflow_id
  end

  def not_a_self_loop
    errors.add(:to_node, :same_as_source) if from_node_id.present? && from_node_id == to_node_id
  end

  # A finish-before chain that loops back on itself can never be scheduled.
  def no_finish_to_start_cycle
    return if workflow.nil? || from_node_id.nil? || to_node_id.nil?

    successors = @finish_before_successors || self.class.finish_before_successors(workflow, except: id)
    frontier = [to_node_id]; seen = Set.new
    until frontier.empty?
      current = frontier.pop
      next unless seen.add?(current)
      return errors.add(:dependency, :circular_finish_before) if current == from_node_id

      frontier.concat(successors.fetch(current, []))
    end
  end
end
