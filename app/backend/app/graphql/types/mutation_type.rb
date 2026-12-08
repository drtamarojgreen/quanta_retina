module Types
  class MutationType < BaseObject
    include Mutations::TeamMutations
    include Mutations::TagMutations
    field :save_workflow, Types::WorkflowType, null: false, description: "Create a project, or update one when id is given" do
      argument :id, ID, required: false
      argument :name, String, required: true
      argument :description, String, required: false
      argument :currency, String, required: false
      argument :planned_start_on, GraphQL::Types::ISO8601Date, required: false
      argument :planned_end_on, GraphQL::Types::ISO8601Date, required: false
      argument :lock_version, Integer, required: false
      argument :team_id, ID, required: false, description: "For a new project: the team it belongs to (you must be able to edit its projects)"
    end
    def save_workflow(name:, id: nil, lock_version: nil, team_id: nil, **attrs)
      user = require_user!
      workflow = id ? owned_workflow!(id) : user.workflows.new(currency: "USD", team: team_id ? editable_team!(team_id) : nil)

      workflow.name = name
      workflow.assign_attributes(attrs.slice(:description, :planned_start_on, :planned_end_on))
      workflow.currency = attrs[:currency].upcase if attrs[:currency]
      workflow.lock_version = lock_version if lock_version && workflow.persisted?
      created = workflow.new_record?
      workflow.save!
      changed!(workflow, created ? "created" : "updated", "project", workflow.id, workflow.name)
      workflow
    rescue ActiveRecord::StaleObjectError
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.stale_workflow"), extensions: { code: "STALE_VERSION" })
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    field :set_exchange_rate, [Types::ExchangeRateType], null: false,
          description: "Set how much one unit of a currency is worth in the project's currency; returns the project's rates" do
      argument :workflow_id, ID, required: true
      argument :currency, String, required: true
      argument :rate, Types::Decimal, required: true
    end
    def set_exchange_rate(workflow_id:, currency:, rate:)
      workflow = owned_workflow!(workflow_id)
      exchange_rate = workflow.exchange_rates.find_or_initialize_by(currency: currency.to_s.upcase)
      exchange_rate.update!(rate: rate)
      changed!(workflow, "updated", "exchange_rate", exchange_rate.id, exchange_rate.currency)
      workflow.exchange_rates.reload
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    field :remove_exchange_rate, [Types::ExchangeRateType], null: false do
      argument :workflow_id, ID, required: true
      argument :currency, String, required: true
    end
    def remove_exchange_rate(workflow_id:, currency:)
      workflow = owned_workflow!(workflow_id)
      removed = workflow.exchange_rates.where(currency: currency.to_s.upcase).delete_all
      changed!(workflow, "removed", "exchange_rate", nil, currency.to_s.upcase) if removed.positive?
      workflow.exchange_rates.reload
    end

    field :upsert_workflow_node, Types::WorkflowNodeType, null: false do
      argument :workflow_id, ID, required: true
      argument :node_id, ID, required: false
      argument :client_key, String, required: true
      argument :type_key, String, required: true
      argument :title, String, required: false
      argument :position_x, Types::Decimal, required: false
      argument :position_y, Types::Decimal, required: false
      argument :width, Types::Decimal, required: false
      argument :height, Types::Decimal, required: false
      argument :estimated_quantity, Types::Decimal, required: false
      argument :estimated_quantity_unit, String, required: false
      argument :planned_start_on, GraphQL::Types::ISO8601Date, required: false
      argument :planned_end_on, GraphQL::Types::ISO8601Date, required: false
      argument :task_status, Types::TaskStatus, required: false
      argument :task_priority, Types::TaskPriority, required: false
      argument :assignee_id, ID, required: false, description: "Someone who can open the project; null unassigns"
      argument :notes, String, required: false
    end
    def upsert_workflow_node(workflow_id:, client_key:, type_key:, node_id: nil, **attrs)
      workflow = owned_workflow!(workflow_id)
      node = node_id ? workflow.workflow_nodes.find(node_id) : workflow.workflow_nodes.find_or_initialize_by(client_key: client_key)
      # A deactivated type cannot be added, but its existing elements stay editable.
      type = node.persisted? && node.node_type.key == type_key ? node.node_type : NodeType.find_by!(key: type_key, active: true)
      type_changed = node.new_record? || node.node_type_id != type.id
      node.assign_attributes(attrs.slice(:title, :position_x, :position_y, :width, :height, :estimated_quantity,
                                         :estimated_quantity_unit, :planned_start_on, :planned_end_on, :task_status, :task_priority, :assignee_id))
      node.notes = attrs[:notes].presence if attrs.key?(:notes)
      node.node_type = type
      node.client_key = client_key
      NodePricing.apply_for_type(node, type) if type_changed
      created = node.new_record?
      node.save!
      changed!(workflow, created ? "created" : "updated", "element", node.id, node.title || type.localized_label)
      node
    rescue ActiveRecord::RecordNotFound
      raise not_found(I18n.t("graphql.errors.node_type_or_node_not_found"))
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    field :set_workflow_node_custom_rate, Types::WorkflowNodeType, null: false do
      argument :workflow_id, ID, required: true
      argument :node_id, ID, required: true
      argument :amount, Types::Decimal, required: true
      argument :unit, Types::RateUnit, required: true
      argument :currency, String, required: true
    end
    def set_workflow_node_custom_rate(workflow_id:, node_id:, amount:, unit:, currency:)
      node = owned_node!(workflow_id, node_id)
      unless node.node_type.allows_custom_rate? && !node.node_type.is_quanta?
        raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.custom_rates_unavailable"), extensions: { code: "FORBIDDEN" })
      end
      node.update!(custom_rate_amount: amount, custom_rate_unit: unit, custom_rate_currency: currency.upcase, standard_rate: nil)
      element_changed!(node)
      node
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    rescue ActiveRecord::StatementInvalid => e
      raise GraphQL::ExecutionError.new(e.cause&.message&.lines&.first&.sub(/\APG::\w+: ERROR:\s*/, "")&.strip || I18n.t("graphql.errors.cost_rejected"), extensions: { code: "VALIDATION_FAILED" })
    end

    field :add_workflow_node_material, Types::MaterialType, null: false, description: "Add a material resource to an element" do
      argument :workflow_id, ID, required: true
      argument :node_id, ID, required: true
      argument :title, String, required: true
      argument :description, String, required: false
      argument :unit_cost, Types::Decimal, required: true
      argument :currency, String, required: false, description: "Defaults to the project currency"
      argument :quantity, Types::Decimal, required: false, description: "Defaults to 1"
    end
    def add_workflow_node_material(workflow_id:, node_id:, title:, unit_cost:, description: nil, currency: nil, quantity: nil)
      node = owned_node!(workflow_id, node_id)
      material = node.materials.create!(title: title.strip, description: description.presence, unit_cost: unit_cost,
        currency: (currency.presence || node.workflow.currency).upcase, quantity: quantity || 1,
        position: (node.materials.maximum(:position) || -1) + 1)
      element_changed!(node)
      material
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    field :update_workflow_node_material, Types::MaterialType, null: false do
      argument :workflow_id, ID, required: true
      argument :material_id, ID, required: true
      argument :title, String, required: false
      argument :description, String, required: false
      argument :unit_cost, Types::Decimal, required: false
      argument :currency, String, required: false
      argument :quantity, Types::Decimal, required: false
    end
    def update_workflow_node_material(workflow_id:, material_id:, **changes)
      material = owned_material!(workflow_id, material_id)
      # Only the arguments given are changed; an explicit null clears the description and is
      # rejected by validation for required fields.
      attributes = changes.slice(:unit_cost, :quantity)
      attributes[:title] = changes[:title].to_s.strip if changes.key?(:title)
      attributes[:currency] = changes[:currency].to_s.upcase if changes.key?(:currency)
      attributes[:description] = changes[:description].presence if changes.key?(:description)
      material.update!(attributes)
      element_changed!(material.workflow_node)
      material
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    field :remove_workflow_node_material, Boolean, null: false do
      argument :workflow_id, ID, required: true
      argument :material_id, ID, required: true
    end
    def remove_workflow_node_material(workflow_id:, material_id:)
      material = owned_material!(workflow_id, material_id)
      material.destroy!
      element_changed!(material.workflow_node)
      true
    end

    field :publish_standard_rate, Types::RateType, null: false do
      argument :node_type_key, String, required: true
      argument :amount, Types::Decimal, required: true
      argument :unit, Types::RateUnit, required: true
      argument :currency, String, required: true
      argument :effective_at, GraphQL::Types::ISO8601DateTime, required: true
      argument :change_note, String, required: false
    end
    def publish_standard_rate(node_type_key:, amount:, unit:, currency:, effective_at:, change_note: nil)
      rate = PublishStandardRate.call!(actor: context[:current_user], node_type_key: node_type_key,
        amount: amount, unit: unit, currency: currency.upcase, effective_at: effective_at, change_note: change_note)
      { amount: rate.amount, unit: rate.unit, currency: rate.currency, source: "standard", version: rate.version, effective_at: rate.effective_at }
    rescue SecurityError
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.admin_required"), extensions: { code: "FORBIDDEN" })
    rescue ArgumentError, ActiveRecord::RecordInvalid, ActiveRecord::RecordNotFound => e
      raise GraphQL::ExecutionError.new(e.message, extensions: { code: "VALIDATION_FAILED" })
    end

    field :refresh_standard_rate, Types::WorkflowNodeType, null: false do
      argument :workflow_id, ID, required: true
      argument :node_id, ID, required: true
    end
    def refresh_standard_rate(workflow_id:, node_id:)
      node = owned_node!(workflow_id, node_id)
      unless node.node_type.is_quanta?
        raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.only_quanta_standard"), extensions: { code: "VALIDATION_FAILED" })
      end
      node.update!(standard_rate: node.node_type.current_standard_rate)
      element_changed!(node)
      node
    end

    field :remove_workflow_node, Boolean, null: false, description: "Delete an element and its connections" do
      argument :workflow_id, ID, required: true
      argument :node_id, ID, required: true
    end
    def remove_workflow_node(workflow_id:, node_id:)
      node = owned_node!(workflow_id, node_id)
      node.destroy!
      changed!(node.workflow, "removed", "element", node.id, node.title || node.node_type.localized_label)
      true
    rescue ActiveRecord::DeleteRestrictionError
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.has_recorded_usage"), extensions: { code: "VALIDATION_FAILED" })
    end

    field :create_workflow_connection, Types::WorkflowConnectionType, null: false, connection: false do
      argument :workflow_id, ID, required: true
      argument :from_node_id, ID, required: true
      argument :to_node_id, ID, required: true
      argument :type, String, required: true
      argument :dependency, Types::ConnectionDependency, required: false, description: "Defaults to CONCURRENT"
    end
    def create_workflow_connection(workflow_id:, from_node_id:, to_node_id:, type:, dependency: nil)
      workflow = owned_workflow!(workflow_id)
      from = workflow.workflow_nodes.find_by(id: from_node_id)
      to = workflow.workflow_nodes.find_by(id: to_node_id)
      raise not_found(I18n.t("graphql.errors.node_not_found")) unless from && to

      connection = workflow.workflow_connections.create!(from_node: from, to_node: to, connection_type: type, dependency: dependency || "concurrent")
      connection_changed!(connection, "created")
      connection
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    rescue ActiveRecord::RecordNotUnique
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.already_connected"), extensions: { code: "VALIDATION_FAILED" })
    end

    field :update_workflow_connection, Types::WorkflowConnectionType, null: false, connection: false do
      argument :workflow_id, ID, required: true
      argument :connection_id, ID, required: true
      argument :type, String, required: false
      argument :dependency, Types::ConnectionDependency, required: false
    end
    def update_workflow_connection(workflow_id:, connection_id:, type: nil, dependency: nil)
      connection = owned_connection!(workflow_id, connection_id)
      connection.connection_type = type if type
      connection.dependency = dependency if dependency
      connection.save!
      connection_changed!(connection, "updated")
      connection
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    field :remove_workflow_connection, Boolean, null: false do
      argument :workflow_id, ID, required: true
      argument :connection_id, ID, required: true
    end
    def remove_workflow_connection(workflow_id:, connection_id:)
      connection = owned_connection!(workflow_id, connection_id)
      connection.destroy!
      connection_changed!(connection, "removed")
      true
    end

    field :import_workflow, Types::WorkflowType, null: false,
      description: "Import a project file all-or-nothing. Into a new project unless workflowId is given." do
      argument :workflow_id, ID, required: false
      argument :project, Types::ImportProjectInput, required: false
      argument :nodes, [Types::ImportNodeInput], required: true
      argument :connections, [Types::ImportConnectionInput], required: true
    end
    def import_workflow(nodes:, connections:, workflow_id: nil, project: nil)
      workflow = WorkflowImport.call!(user: require_user!, workflow_id: workflow_id, project: project, nodes: nodes, connections: connections)
      changed!(workflow, "created", "import", nil, I18n.t("activity.imported_count", count: nodes.size))
      workflow
    rescue WorkflowImport::Invalid => e
      raise GraphQL::ExecutionError.new(e.message, extensions: { code: "VALIDATION_FAILED", details: e.details })
    end

    field :record_resource_usage, Types::ResourceUsageType, null: false do
      argument :workflow_id, ID, required: true
      argument :node_id, ID, required: true
      argument :execution_id, ID, required: true
      argument :quantity, Types::Decimal, required: true
      argument :occurred_at, GraphQL::Types::ISO8601DateTime, required: true
      argument :idempotency_key, String, required: true
    end
    def record_resource_usage(workflow_id:, node_id:, execution_id:, quantity:, occurred_at:, idempotency_key:)
      actor = context[:current_user]
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.executor_required"), extensions: { code: "FORBIDDEN" }) unless actor&.executor? || actor&.admin?

      workflow = Workflow.find_by(id: workflow_id)
      raise not_found(I18n.t("graphql.errors.workflow_not_found")) unless workflow && (actor.admin? || workflow.owner_id == actor.id)

      node = workflow.workflow_nodes.find_by(id: node_id)
      raise not_found(I18n.t("graphql.errors.node_not_found")) unless node

      RecordResourceUsage.call!(workflow_node: node, execution_id: execution_id, quantity: quantity,
                                occurred_at: occurred_at, idempotency_key: idempotency_key)
    rescue ArgumentError => e
      raise GraphQL::ExecutionError.new(e.message, extensions: { code: "VALIDATION_FAILED" })
    end

    private

    def require_user!
      context[:current_user] || raise(GraphQL::ExecutionError.new(I18n.t("graphql.errors.sign_in_required"), extensions: { code: "UNAUTHENTICATED" }))
    end

    # A project the signed-in person may change: their own, or their team's if they are an
    # owner or editor there. Viewers get FORBIDDEN, and anyone else NOT_FOUND.
    def owned_workflow!(workflow_id)
      user = require_user!
      workflow = Workflow.accessible_to(user).find_by(id: workflow_id) || raise(not_found(I18n.t("graphql.errors.workflow_not_found")))
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.read_only_project"), extensions: { code: "FORBIDDEN" }) unless workflow.editable_by?(user)

      workflow
    end

    def editable_team!(team_id)
      team = require_user!.teams.find_by(id: team_id) || raise(not_found(I18n.t("graphql.errors.team_not_found")))
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.read_only_team"), extensions: { code: "FORBIDDEN" }) unless Team::EDITING_ROLES.include?(team.role_of(context[:current_user]))

      team
    end

    # Logs a change and bumps the project's revision, for the activity feed and teammates' designers.
    def changed!(workflow, action, subject_type, subject_id = nil, label = nil)
      workflow.record_activity!(actor: context[:current_user], action: action, subject_type: subject_type, subject_id: subject_id, subject_label: label)
    end

    def element_changed!(node) = changed!(node.workflow, "updated", "element", node.id, node.title || node.node_type.localized_label)

    def connection_changed!(connection, action)
      changed!(connection.workflow, action, "connection", connection.id,
               "#{connection.from_node.title || connection.from_node.node_type.localized_label} → #{connection.to_node.title || connection.to_node.node_type.localized_label}")
    end

    def owned_node!(workflow_id, node_id)
      workflow = owned_workflow!(workflow_id)
      workflow.workflow_nodes.find_by(id: node_id) || raise(not_found(I18n.t("graphql.errors.node_not_found")))
    end

    def owned_connection!(workflow_id, connection_id)
      workflow = owned_workflow!(workflow_id)
      workflow&.workflow_connections&.find_by(id: connection_id) || raise(not_found(I18n.t("graphql.errors.connection_not_found")))
    end

    def owned_material!(workflow_id, material_id)
      workflow = owned_workflow!(workflow_id)
      material = WorkflowNodeMaterial.joins(:workflow_node).find_by(id: material_id, workflow_nodes: { workflow_id: workflow.id })
      material || raise(not_found(I18n.t("graphql.errors.material_not_found")))
    end

    def not_found(message) = GraphQL::ExecutionError.new(message, extensions: { code: "NOT_FOUND" })

    def validation_failed(error)
      GraphQL::ExecutionError.new(error.record.errors.full_messages.join(", "), extensions: { code: "VALIDATION_FAILED" })
    end
  end
end
