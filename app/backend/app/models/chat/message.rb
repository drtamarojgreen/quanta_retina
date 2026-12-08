module Chat
  class Message < ApplicationRecord
    PAGE_SIZE = 100

    belongs_to :room, class_name: "Chat::Room", inverse_of: :messages
    belongs_to :author, class_name: "Chat::User", foreign_key: :user_id, inverse_of: :messages

    validates :message, presence: true

    def self.matching(term)
      return all if term.blank?

      where("chat_messages.message ILIKE ?", "%#{sanitize_sql_like(term)}%")
    end

    # The most recent PAGE_SIZE messages of a room, oldest first.
    def self.recent_for_room(room_id, search: nil)
      where(room_id: room_id).matching(search).includes(:author)
        .order(created_at: :desc, id: :desc).limit(PAGE_SIZE).to_a.reverse
    end

    def edited? = updated_at.present? && created_at.present? && updated_at > created_at

    def as_api_json
      {
        id: id,
        room_id: room_id,
        user_id: user_id,
        message: message,
        created_at: created_at,
        updated_at: edited? ? updated_at : nil,
        author_name: author.username
      }
    end
  end
end
