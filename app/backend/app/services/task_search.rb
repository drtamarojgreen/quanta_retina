# Elements as tasks, across every project a person can open: filtered by tag, status, assignee,
# project, or text, most pressing first, a page at a time.
class TaskSearch
  MAX_LIMIT = 200
  STATUS_ORDER = Arel.sql("CASE workflow_nodes.task_status WHEN 'blocked' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'not_started' THEN 2 ELSE 3 END")
  PRIORITY_ORDER = Arel.sql("CASE workflow_nodes.task_priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END")

  def self.call(user:, tag_names: nil, statuses: nil, assigned_to_me: false, workflow_id: nil, search: nil, limit: 50, offset: 0)
    scope = WorkflowNode.joins(:node_type).where(workflow_id: Workflow.accessible_to(user).select(:id)).where.not(node_types: { resource_kind: "annotation" })
    scope = scope.where(task_status: statuses) if statuses.present?
    scope = scope.where(assignee_id: user.id) if assigned_to_me
    scope = scope.where(workflow_id: workflow_id) if workflow_id.present?
    if tag_names.present?
      names = tag_names.map { |name| name.to_s.squish.downcase }
      scope = scope.where(id: WorkflowNode.joins(:tags).where("lower(tags.name) IN (?)", names).select(:id))
    end
    if search.present?
      pattern = "%#{ActiveRecord::Base.sanitize_sql_like(search.strip)}%"
      scope = scope.where("workflow_nodes.title ILIKE :p OR workflow_nodes.notes ILIKE :p OR node_types.label ILIKE :p", p: pattern)
    end
    tasks = scope.includes(:node_type, :standard_rate, :materials, :tags, :assignee, :workflow)
                 .order(STATUS_ORDER, PRIORITY_ORDER, Arel.sql("workflow_nodes.planned_end_on ASC NULLS LAST"), "workflow_nodes.title", "workflow_nodes.id")
                 .limit(limit.clamp(1, MAX_LIMIT)).offset([offset, 0].max)
    { total_count: scope.count, tasks: tasks.to_a }
  end
end
