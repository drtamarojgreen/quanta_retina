# What changed in a project after a revision, from its activity log: the changed elements and
# connections as they are now, which ones are gone, and whether the project itself changed.
class ProjectChanges
  # Beyond this many changes, a designer reloads the whole project instead.
  MAX_ACTIVITIES = 500

  def self.call(workflow, since:) = new(workflow, since).call

  def initialize(workflow, since)
    @workflow = workflow; @since = since
  end

  def call
    activities = @workflow.activities.where("revision > ?", @since).includes(:actor).order(:revision).limit(MAX_ACTIVITIES + 1).to_a
    reload = activities.size > MAX_ACTIVITIES || activities.any? { |activity| activity.subject_type == "import" }
    node_ids = ids_of(activities, "element"); connection_ids = ids_of(activities, "connection")
    nodes = reload ? [] : @workflow.workflow_nodes.where(id: node_ids).includes(:node_type, :standard_rate, :materials, :tags, :assignee).order(:created_at, :id).to_a
    connections = reload ? [] : @workflow.workflow_connections.where(id: connection_ids).includes(from_node: :node_type, to_node: :node_type).order(:created_at, :id).to_a
    { revision: @workflow.revision, activities: activities.last(50), reload: reload,
      nodes: nodes, removed_node_ids: reload ? [] : node_ids - nodes.map(&:id),
      connections: connections, removed_connection_ids: reload ? [] : connection_ids - connections.map(&:id),
      project_changed: activities.any? { |activity| %w[project exchange_rate team].include?(activity.subject_type) } }
  end

  private

  def ids_of(activities, type) = activities.select { |activity| activity.subject_type == type && activity.subject_id }.map(&:subject_id).uniq
end
