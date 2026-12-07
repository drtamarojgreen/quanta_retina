class NodeType < ApplicationRecord
  has_many :standard_rates, dependent: :restrict_with_exception
  has_many :workflow_nodes, dependent: :restrict_with_exception

  validates :key, presence: true, uniqueness: true

  def current_standard_rate(at: Time.current)
    standard_rates.where("effective_at <= ?", at).order(effective_at: :desc, version: :desc).first
  end
end
