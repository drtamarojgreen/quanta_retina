class User < ApplicationRecord
  has_secure_password
  has_many :workflows, foreign_key: :owner_id, dependent: :destroy
  has_many :team_memberships, dependent: :destroy
  has_many :teams, through: :team_memberships
  enum :role, { member: "member", admin: "admin", executor: "executor" }

  validates :email, presence: true, uniqueness: { case_sensitive: false }
end
