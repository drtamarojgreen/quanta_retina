# People who share projects. Owners manage the team; editors change its projects; viewers read them.
class Team < ApplicationRecord
  ROLES = %w[owner editor viewer].freeze
  EDITING_ROLES = %w[owner editor].freeze

  has_many :memberships, class_name: "TeamMembership", dependent: :destroy
  has_many :users, through: :memberships
  has_many :workflows, dependent: :nullify
  has_many :tags, dependent: :destroy

  validates :name, presence: true, length: { maximum: 100 }
  normalizes :name, with: ->(name) { name.squish }

  def role_of(user) = user && memberships.find { |membership| membership.user_id == user.id }&.role
end
