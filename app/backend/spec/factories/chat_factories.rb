FactoryBot.define do
  factory :chat_user, class: "Chat::User" do
    sequence(:username) { |n| "chatter#{n}" }
  end

  factory :chat_room, class: "Chat::Room" do
    sequence(:name) { |n| "Room #{n}" }
  end

  factory :chat_message, class: "Chat::Message" do
    association :room, factory: :chat_room
    association :author, factory: :chat_user
    sequence(:message) { |n| "Message #{n}" }
  end
end
