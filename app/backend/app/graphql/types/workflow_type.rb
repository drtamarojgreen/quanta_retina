module Types
  class WorkflowType < BaseObject
    graphql_name "Workflow"
    field :id, ID, null: false
    field :name, String, null: false
    field :description, String, null: true
    field :currency, String, null: false
    field :planned_start_on, GraphQL::Types::ISO8601Date, null: true
    field :planned_end_on, GraphQL::Types::ISO8601Date, null: true
    field :lock_version, Integer, null: false
    field :nodes, [WorkflowNodeType], null: false
    field :connections, [WorkflowConnectionType], null: false, connection: false
    field :node_types, [NodeTypeType], null: false, description: "Each component type the project's elements use, once"
    field :schedule_conflicts, [ScheduleConflictType], null: false, description: "Only the connections whose planned dates break their timing"
    field :estimate, WorkflowEstimateType, null: false
    field :exchange_rates, [ExchangeRateType], null: false
    field :revision, Integer, null: false, description: "Bumped by every change; see changesSince"
    field :my_role, TeamRole, null: false, description: "OWNER and EDITOR can change the project; VIEWER can only read it"
    field :team, TeamType, null: true
    field :members, [MemberType], null: false, description: "Everyone who can open the project: the people tasks can be assigned to"
    field :tags, [TagType], null: false, description: "The tags of the project's workspace (its team's, or its owner's own)"
    field :recent_activities, [ActivityType], null: false do
      argument :limit, Integer, required: false, default_value: 10
    end
    field :changes_since, ProjectChangesType, null: false, description: "What changed after a revision" do
      argument :revision, Integer, required: true
    end

    field :owned_by_me, Boolean, null: false, description: "Whether the signed-in person created the project, and so decides its team"

    def my_role = object.role_for(context[:current_user])
    def owned_by_me = object.owner_id == context[:current_user]&.id
    def tags = object.tags_in_workspace.order(Arel.sql("lower(name)"))
    def recent_activities(limit:) = object.activities.includes(:actor).order(revision: :desc).limit(limit.clamp(1, 50))
    def changes_since(revision:) = ProjectChanges.call(object, since: revision)
    field :resource_usage_totals, [CurrencyTotalType], null: false
    field :cost_schedule, CostScheduleType, null: false do
      argument :granularity, ScheduleGranularity, required: false, default_value: "month"
    end
    def nodes = object.priced_nodes
    def node_types = object.priced_nodes.map(&:node_type).uniq.sort_by(&:key)

    def schedule_conflicts
      object.conflicting_connections.filter_map do |connection|
        message = connection.schedule_conflict
        message && { connection_id: connection.id, message: message }
      end
    end
    # Only conflicting connections need their elements (to word the message); those come from the
    # elements already loaded for the project instead of another query.
    def connections
      rows = object.workflow_connections.order(:created_at, :id).to_a
      flagged = rows.select(&:in_conflict)
      if flagged.any?
        by_id = object.priced_nodes.index_by(&:id)
        flagged.each do |connection|
          connection.association(:from_node).target = by_id[connection.from_node_id]
          connection.association(:to_node).target = by_id[connection.to_node_id]
        end
      end
      rows
    end
    def estimate = object.estimate

    def cost_schedule(granularity:)
      object.cost_schedule(granularity: granularity)
    rescue ArgumentError => e
      raise GraphQL::ExecutionError.new(e.message, extensions: { code: "VALIDATION_FAILED" })
    end
    def resource_usage_totals
      object.resource_usages.group(:currency).sum(:cost_amount).map { |currency, amount| { currency: currency, amount: amount } }
    end
  end
end
