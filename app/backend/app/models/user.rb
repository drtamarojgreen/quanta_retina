class User < ApplicationRecord
  has_secure_password
  has_many :workflows, foreign_key: :owner_id, dependent: :destroy
  enum :role, { member: "member", admin: "admin", executor: "executor" }

  validates :email, presence: true, uniqueness: { case_sensitive: false }
end
