# A material resource used by a project element: an item with a unit cost and a quantity.
class WorkflowNodeMaterial < ApplicationRecord
  belongs_to :workflow_node

  validates :title, presence: true, length: { maximum: 200 }
  validates :description, length: { maximum: 2000 }
  # Bounds mirror the numeric(19,6) / numeric(20,6) columns.
  validates :unit_cost, numericality: { greater_than_or_equal_to: 0, less_than: 1e13 }
  validates :quantity, numericality: { greater_than_or_equal_to: 0, less_than: 1e14 }
  validates :currency, currency: true
  validate :element_can_carry_materials

  def cost = (BigDecimal(unit_cost.to_s) * BigDecimal(quantity.to_s)).round(6)

  private

  def element_can_carry_materials
    errors.add(:base, :annotations_cannot_carry_materials) if workflow_node&.node_type&.annotation?
  end
end
