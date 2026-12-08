module Types
  class MaterialType < BaseObject
    graphql_name "Material"
    description "A material resource used by a project element: an item with a unit cost and a quantity"
    field :id, ID, null: false
    field :title, String, null: false
    field :description, String, null: true
    field :unit_cost, Decimal, null: false
    field :currency, String, null: false
    field :quantity, Decimal, null: false
    field :cost, Decimal, null: false, description: "unitCost × quantity"
    field :position, Integer, null: false
    field :workflow, WorkflowType, null: false, description: "The project, for its totals as of this change"
    def workflow = object.workflow_node.workflow
  end
end
