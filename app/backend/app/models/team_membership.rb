class TeamMembership < ApplicationRecord
  belongs_to :team
  belongs_to :user

  validates :role, inclusion: { in: Team::ROLES }
  validates :user_id, uniqueness: { scope: :team_id, message: :already_a_member }
end
