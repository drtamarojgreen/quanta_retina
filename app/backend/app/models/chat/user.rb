module Chat
  class User < ApplicationRecord
    TOKEN_PURPOSE = :chat_api

    has_many :messages, class_name: "Chat::Message", foreign_key: :user_id, inverse_of: :author, dependent: :restrict_with_exception

    before_validation :assign_user_code, on: :create
    validates :username, presence: true
    validates :user_code, presence: true, uniqueness: true

    def self.generate_user_code = "TJG-#{SecureRandom.hex(2).upcase}-#{SecureRandom.hex(2).upcase}"

    # Signed with secret_key_base, so tokens cannot be forged from a user id.
    def self.from_api_token(token) = find_signed(token, purpose: TOKEN_PURPOSE)

    def api_token = signed_id(purpose: TOKEN_PURPOSE)

    def as_api_json = { id: id, username: username, user_code: user_code, created_at: created_at }

    private

    def assign_user_code
      return if user_code.present?

      self.user_code = loop do
        candidate = self.class.generate_user_code
        break candidate unless self.class.exists?(user_code: candidate)
      end
    end
  end
end
