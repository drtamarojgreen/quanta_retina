# A label for elements, shared by every project in one workspace: a team's, or one person's own.
class Tag < ApplicationRecord
  COLORS = %w[slate blue green amber red purple teal pink].freeze

  belongs_to :team, optional: true
  belongs_to :owner, class_name: "User", optional: true
  has_and_belongs_to_many :workflow_nodes, join_table: :workflow_node_tags

  normalizes :name, with: ->(name) { name.squish }
  validates :name, presence: true, length: { maximum: 40 }
  validates :color, inclusion: { in: COLORS }
  validate :one_workspace
  validate :name_unique_in_workspace

  # Tags of the workspace a project belongs to.
  def self.for_workspace(team_id:, owner_id:) = team_id ? where(team_id: team_id) : where(team_id: nil, owner_id: owner_id)

  private

  def one_workspace
    errors.add(:base, :tag_needs_one_workspace) unless team_id.present? ^ owner_id.present?
  end

  def name_unique_in_workspace
    return if name.blank?

    taken = Tag.for_workspace(team_id: team_id, owner_id: owner_id).where("lower(name) = ?", name.downcase).where.not(id: id).exists?
    errors.add(:name, :taken) if taken
  end
end
