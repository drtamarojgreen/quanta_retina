class StandardRate < ApplicationRecord
  UNITS = RateUnits::STANDARD
  belongs_to :node_type
  belongs_to :published_by, class_name: "User"
  validates :version, numericality: { only_integer: true, greater_than: 0 }, uniqueness: { scope: :node_type_id }
  validates :amount, numericality: { greater_than_or_equal_to: 0 }
  validates :unit, inclusion: { in: UNITS }
  validates :currency, currency: true
  validate :quanta_node_type

  private

  def quanta_node_type
    errors.add(:node_type, :must_be_quanta_type) if node_type && !node_type.is_quanta?
  end
end
