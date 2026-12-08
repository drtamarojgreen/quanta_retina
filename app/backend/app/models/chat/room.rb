module Chat
  class Room < ApplicationRecord
    has_many :messages, class_name: "Chat::Message", foreign_key: :room_id, inverse_of: :room, dependent: :destroy

    validates :name, presence: true

    def as_api_json = { id: id, name: name, created_at: created_at }
  end
end
