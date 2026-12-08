class NodeType < ApplicationRecord
  RESOURCE_KINDS = %w[agentic human annotation].freeze

  has_many :standard_rates, dependent: :restrict_with_exception
  has_many :workflow_nodes, dependent: :restrict_with_exception

  validates :key, presence: true, uniqueness: true
  validates :label, :palette_group, presence: true
  validates :resource_kind, inclusion: { in: RESOURCE_KINDS }
  validates :default_rate_unit, inclusion: { in: RateUnits::ALL }, allow_nil: true
  validate :annotations_are_unpriced

  # The name and description in the current locale, falling back to the English source.
  def localized_label = label_translations[I18n.locale.to_s].presence || label
  def localized_description = description_translations[I18n.locale.to_s].presence || description

  def annotation? = resource_kind == "annotation"
  def billable? = !annotation?
  def human? = resource_kind == "human"
  def allowed_rate_units = RateUnits.allowed_for(self)

  def current_standard_rate(at: Time.current)
    standard_rates.where("effective_at <= ?", at).order(effective_at: :desc, version: :desc).first
  end

  private

  def annotations_are_unpriced
    errors.add(:resource_kind, :annotations_cannot_carry_rates) if annotation? && (is_quanta? || allows_custom_rate?)
  end
end
