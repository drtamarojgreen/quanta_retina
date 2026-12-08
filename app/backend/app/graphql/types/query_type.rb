module Types
  class QueryType < BaseObject
    field :workflows, [Types::WorkflowType], null: false
    def workflows
      user = context[:current_user] || raise(GraphQL::ExecutionError.new(I18n.t("graphql.errors.sign_in_required"), extensions: { code: "UNAUTHENTICATED" }))
      Workflow.accessible_to(user).includes(:team).order(updated_at: :desc)
    end

    field :workflow, Types::WorkflowType, null: true do
      argument :id, ID, required: true
    end
    def workflow(id:)
      user = context[:current_user] or raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.sign_in_required"), extensions: { code: "UNAUTHENTICATED" })
      Workflow.accessible_to(user).find_by(id: id) || raise(GraphQL::ExecutionError.new(I18n.t("graphql.errors.workflow_not_found"), extensions: { code: "NOT_FOUND" }))
    end

    field :node_types, [Types::NodeTypeType], null: false do
      argument :active, Boolean, required: false, default_value: true
    end
    def node_types(active: true) = NodeType.where(active: active).order(:key)

    field :teams, [Types::TeamType], null: false, description: "The signed-in person's teams"
    def teams = require_user.teams.includes(memberships: :user).order(:name)

    field :tasks, Types::TaskPageType, null: false, description: "Elements across every project the signed-in person can open, as tasks" do
      argument :tag_names, [String], required: false, description: "Tagged with any of these (matched by name, across workspaces)"
      argument :statuses, [Types::TaskStatus], required: false
      argument :assigned_to_me, Boolean, required: false, default_value: false
      argument :workflow_id, ID, required: false
      argument :search, String, required: false
      argument :limit, Integer, required: false, default_value: 50
      argument :offset, Integer, required: false, default_value: 0
    end
    def tasks(**filters) = TaskSearch.call(user: require_user, **filters)

    field :currencies, [Types::CurrencyType], null: false, description: "Active ISO 4217 currencies"
    def currencies = Currencies::MINOR_UNITS.map { |code, minor_units| { code: code, minor_units: minor_units } }

    private

    def require_user
      context[:current_user] || raise(GraphQL::ExecutionError.new(I18n.t("graphql.errors.sign_in_required"), extensions: { code: "UNAUTHENTICATED" }))
    end
  end
end
