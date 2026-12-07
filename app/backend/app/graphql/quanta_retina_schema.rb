class QueryType < Types::BaseObject
  field :workflows, [Types::WorkflowType], null: false
  def workflows
    user = context[:current_user] || raise(GraphQL::ExecutionError.new("Sign in required", extensions: { code: "UNAUTHENTICATED" }))
    user.workflows.order(updated_at: :desc)
  end

  field :workflow, Types::WorkflowType, null: true do
    argument :id, ID, required: true
  end
  def workflow(id:)
    user = context[:current_user] or raise GraphQL::ExecutionError.new("Sign in required", extensions: { code: "UNAUTHENTICATED" })
    user.workflows.find_by(id: id) || raise(GraphQL::ExecutionError.new("Workflow not found", extensions: { code: "NOT_FOUND" }))
  end

  field :node_types, [Types::NodeTypeType], null: false do
    argument :active, Boolean, required: false, default_value: true
  end
  def node_types(active: true) = NodeType.where(active: active).order(:key)
end

class MutationType < Types::BaseObject
  field :save_workflow, Types::WorkflowType, null: false do
    argument :id, ID, required: false
    argument :name, String, required: true
    argument :currency, String, required: false, default_value: "USD"
    argument :lock_version, Integer, required: false
  end
  def save_workflow(id: nil, name:, currency: "USD", lock_version: nil)
    user = require_user!
    workflow = id ? user.workflows.find_by(id: id) : user.workflows.new
    raise GraphQL::ExecutionError.new("Workflow not found", extensions: { code: "NOT_FOUND" }) unless workflow
    workflow.assign_attributes(name: name, currency: currency)
    workflow.lock_version = lock_version if lock_version && workflow.persisted?
    workflow.save!
    workflow
  rescue ActiveRecord::StaleObjectError
    raise GraphQL::ExecutionError.new("Workflow changed; reload and retry", extensions: { code: "STALE_VERSION" })
  rescue ActiveRecord::RecordInvalid => e
    raise GraphQL::ExecutionError.new(e.record.errors.full_messages.join(", "), extensions: { code: "VALIDATION_FAILED" })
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
  end
  def upsert_workflow_node(workflow_id:, client_key:, type_key:, **attrs)
    workflow = require_user!.workflows.find_by(id: workflow_id)
    raise GraphQL::ExecutionError.new("Workflow not found", extensions: { code: "NOT_FOUND" }) unless workflow
    node_id = attrs.delete(:node_id)
    node = node_id ? workflow.workflow_nodes.find(node_id) : workflow.workflow_nodes.find_or_initialize_by(client_key: client_key)
    type = NodeType.find_by!(key: type_key, active: true)
    node.assign_attributes(attrs.slice(:title, :position_x, :position_y, :width, :height, :estimated_quantity, :estimated_quantity_unit))
    node.node_type = type
    node.client_key = client_key
    if type.is_quanta?
      node.custom_rate_amount = node.custom_rate_unit = node.custom_rate_currency = nil
      node.standard_rate = type.current_standard_rate
    else
      node.standard_rate = nil
      unless type.allows_custom_rate?
        node.custom_rate_amount = node.custom_rate_unit = node.custom_rate_currency = nil
      end
    end
    node.save!
    node
  rescue ActiveRecord::RecordNotFound
    raise GraphQL::ExecutionError.new("Node type or node not found", extensions: { code: "NOT_FOUND" })
  rescue ActiveRecord::RecordInvalid => e
    raise GraphQL::ExecutionError.new(e.record.errors.full_messages.join(", "), extensions: { code: "VALIDATION_FAILED" })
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
    raise GraphQL::ExecutionError.new("Custom rates are unavailable", extensions: { code: "FORBIDDEN" }) unless node.node_type.allows_custom_rate? && !node.node_type.is_quanta?
    node.update!(custom_rate_amount: amount, custom_rate_unit: unit, custom_rate_currency: currency.upcase, standard_rate: nil)
    node
  rescue ActiveRecord::RecordInvalid => e
    raise GraphQL::ExecutionError.new(e.record.errors.full_messages.join(", "), extensions: { code: "VALIDATION_FAILED" })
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
    raise GraphQL::ExecutionError.new("Administrator access required", extensions: { code: "FORBIDDEN" })
  rescue ArgumentError => e
    raise GraphQL::ExecutionError.new(e.message, extensions: { code: "VALIDATION_FAILED" })
  rescue ActiveRecord::RecordInvalid, ActiveRecord::RecordNotFound => e
    raise GraphQL::ExecutionError.new(e.message, extensions: { code: "VALIDATION_FAILED" })
  end

  field :refresh_standard_rate, Types::WorkflowNodeType, null: false do
    argument :workflow_id, ID, required: true
    argument :node_id, ID, required: true
  end
  def refresh_standard_rate(workflow_id:, node_id:)
    node = owned_node!(workflow_id, node_id)
    raise GraphQL::ExecutionError.new("Only Quanta nodes use standard rates", extensions: { code: "VALIDATION_FAILED" }) unless node.node_type.is_quanta?
    node.update!(standard_rate: node.node_type.current_standard_rate)
    node
  end

  field :remove_workflow_node, Boolean, null: false do
    argument :workflow_id, ID, required: true
    argument :node_id, ID, required: true
  end
  def remove_workflow_node(workflow_id:, node_id:)
    owned_node!(workflow_id, node_id).destroy!
    true
  end

  field :create_workflow_connection, Types::WorkflowConnectionType, null: false do
    argument :workflow_id, ID, required: true
    argument :from_node_id, ID, required: true
    argument :to_node_id, ID, required: true
    argument :type, String, required: true
  end
  def create_workflow_connection(workflow_id:, from_node_id:, to_node_id:, type:)
    workflow = require_user!.workflows.find_by(id: workflow_id)
    raise GraphQL::ExecutionError.new("Workflow not found", extensions: { code: "NOT_FOUND" }) unless workflow
    from = workflow.workflow_nodes.find_by(id: from_node_id)
    to = workflow.workflow_nodes.find_by(id: to_node_id)
    raise GraphQL::ExecutionError.new("Node not found", extensions: { code: "NOT_FOUND" }) unless from && to
    workflow.workflow_connections.create!(from_node: from, to_node: to, connection_type: type)
  rescue ActiveRecord::RecordInvalid => e
    raise GraphQL::ExecutionError.new(e.record.errors.full_messages.join(", "), extensions: { code: "VALIDATION_FAILED" })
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
    raise GraphQL::ExecutionError.new("Executor access required", extensions: { code: "FORBIDDEN" }) unless actor&.executor? || actor&.admin?
    workflow = Workflow.find_by(id: workflow_id)
    raise GraphQL::ExecutionError.new("Workflow not found", extensions: { code: "NOT_FOUND" }) unless workflow
    unless actor.admin? || (actor.executor? && workflow.owner_id == actor.id)
      raise GraphQL::ExecutionError.new("Workflow not found", extensions: { code: "NOT_FOUND" })
    end
    node = workflow&.workflow_nodes&.find_by(id: node_id)
    raise GraphQL::ExecutionError.new("Node not found", extensions: { code: "NOT_FOUND" }) unless node
    RecordResourceUsage.call!(workflow_node: node, execution_id: execution_id, quantity: quantity,
                              occurred_at: occurred_at, idempotency_key: idempotency_key)
  rescue ArgumentError => e
    raise GraphQL::ExecutionError.new(e.message, extensions: { code: "VALIDATION_FAILED" })
  end

  private
  def require_user!
    context[:current_user] || raise(GraphQL::ExecutionError.new("Sign in required", extensions: { code: "UNAUTHENTICATED" }))
  end
  def owned_node!(workflow_id, node_id)
    workflow = require_user!.workflows.find_by(id: workflow_id)
    workflow&.workflow_nodes&.find_by(id: node_id) || raise(GraphQL::ExecutionError.new("Node not found", extensions: { code: "NOT_FOUND" }))
  end
end

class QuantaRetinaSchema < GraphQL::Schema
  query QueryType
  mutation MutationType
  use GraphQL::Dataloader
end
