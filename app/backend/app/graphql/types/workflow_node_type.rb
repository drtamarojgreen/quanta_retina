module Types
  class WorkflowNodeType < BaseObject
    graphql_name "WorkflowNode"
    field :id, ID, null: false
    field :client_key, String, null: false
    field :type, NodeTypeType, null: false, method: :node_type
    field :type_key, String, null: false, description: "The component type's key; the project lists each type once in nodeTypes"
    def type_key = object.node_type.key
    field :workflow, WorkflowType, null: false, description: "The project, for its totals as of this change"
    field :task_status, TaskStatus, null: false
    field :task_priority, TaskPriority, null: false
    field :assignee, UserType, null: true
    field :notes, String, null: true
    field :tags, [TagType], null: false
    field :connection_timings, [ConnectionTimingType], null: false,
          description: "This element's connections and whether their dates fit: the only conflicts an edit to it can change"
    def connection_timings
      WorkflowConnection.where(workflow_id: object.workflow_id).where("from_node_id = :id OR to_node_id = :id", id: object.id)
                        .includes(from_node: :node_type, to_node: :node_type).order(:created_at, :id)
                        .map { |connection| { connection_id: connection.id, schedule_conflict: connection.in_conflict ? connection.schedule_conflict : nil } }
    end
    field :title, String, null: true
    field :position_x, Decimal, null: false
    field :position_y, Decimal, null: false
    field :width, Decimal, null: true
    field :height, Decimal, null: true
    field :estimated_quantity, Decimal, null: true
    field :estimated_quantity_unit, String, null: true
    field :planned_start_on, GraphQL::Types::ISO8601Date, null: true
    field :planned_end_on, GraphQL::Types::ISO8601Date, null: true
    field :rate, RateType, null: true
    field :estimate, NodeEstimateType, null: false

    field :materials, [MaterialType], null: false
    field :material_totals, [CurrencyTotalType], null: false, description: "Cost of this element's materials, by currency"

    def rate = object.effective_rate
    def material_totals = NodeEstimateCalculator.material_totals(object)
    def estimate = NodeEstimateCalculator.call(object).to_h
  end
end
