require "rails_helper"

RSpec.describe "Chat API", type: :request do
  let(:user) { create(:chat_user, username: "Tamaro") }
  let(:auth) { { "Authorization" => "Bearer #{user.api_token}" } }
  let(:room) { create(:chat_room, name: "General") }

  def json = JSON.parse(response.body)

  describe "POST /api/users" do
    it "registers a user with a generated login code" do
      post "/api/users", params: { username: "Ada", registration_token: Chat.registration_token }, as: :json
      expect(response).to have_http_status(:ok)
      expect(json).to include("username" => "Ada")
      expect(json["user_code"]).to match(/\ATJG-[0-9A-F]{4}-[0-9A-F]{4}\z/)
    end

    it "rejects an invalid registration token" do
      post "/api/users", params: { username: "Ada", registration_token: "wrong" }, as: :json
      expect(response).to have_http_status(:forbidden)
      expect(json["detail"]).to eq("Invalid registration token")
      expect(Chat::User.count).to eq(0)
    end

    it "is closed when no registration token is configured" do
      allow(Chat).to receive(:registration_token).and_return(nil)
      post "/api/users", params: { username: "Ada", registration_token: "anything" }, as: :json
      expect(response).to have_http_status(:forbidden)
      expect(json["detail"]).to eq("Registration is closed: CHAT_REGISTRATION_TOKEN is not configured")
    end

    it "requires a username" do
      post "/api/users", params: { registration_token: Chat.registration_token }, as: :json
      expect(response).to have_http_status(:unprocessable_content)
    end
  end

  describe "POST /api/login" do
    it "returns a token for a known user code" do
      post "/api/login", params: { user_code: user.user_code }, as: :json
      expect(response).to have_http_status(:ok)
      expect(json).to include("user_id" => user.id, "username" => "Tamaro")
      expect(Chat::User.from_api_token(json["token"])).to eq(user)
    end

    it "returns 404 for an unknown user code" do
      post "/api/login", params: { user_code: "TJG-0000-0000" }, as: :json
      expect(response).to have_http_status(:not_found)
      expect(json["detail"]).to eq("User code not found")
    end
  end

  describe "authentication" do
    it "requires a bearer token" do
      get "/api/rooms"
      expect(response).to have_http_status(:unauthorized)
      expect(json["detail"]).to eq("Not authenticated")
    end

    it "rejects tokens built from a user id, as the old service issued" do
      get "/api/rooms", headers: { "Authorization" => "Bearer token-#{user.id}" }
      expect(response).to have_http_status(:unauthorized)
      expect(json["detail"]).to eq("Invalid token")
    end

    it "does not accept workflow designer signed ids as chat tokens" do
      workflow_user = create(:user)
      get "/api/rooms", headers: { "Authorization" => "Bearer #{workflow_user.signed_id}" }
      expect(response).to have_http_status(:unauthorized)
    end
  end

  describe "GET /api/rooms" do
    it "lists rooms in creation order" do
      general = create(:chat_room, name: "General")
      development = create(:chat_room, name: "Development")
      get "/api/rooms", headers: auth
      expect(json.map { |r| r["id"] }).to eq([general.id, development.id])
    end
  end

  describe "messages" do
    it "creates and lists messages with author names" do
      post "/api/messages", params: { room_id: room.id, message: "Hello" }, headers: auth, as: :json
      expect(response).to have_http_status(:ok)
      expect(json).to include("room_id" => room.id, "user_id" => user.id, "message" => "Hello", "author_name" => "Tamaro", "updated_at" => nil)

      get "/api/messages", params: { room_id: room.id }, headers: auth
      expect(json.map { |m| m["message"] }).to eq(["Hello"])
    end

    it "returns messages oldest first and filters by a case-insensitive search" do
      create(:chat_message, room: room, message: "Deploy at noon", created_at: 2.minutes.ago)
      create(:chat_message, room: room, message: "lunch?", created_at: 1.minute.ago)
      create(:chat_message, room: room, message: "deploy done")
      create(:chat_message, message: "deploy elsewhere")

      get "/api/messages", params: { room_id: room.id }, headers: auth
      expect(json.map { |m| m["message"] }).to eq(["Deploy at noon", "lunch?", "deploy done"])

      get "/api/messages", params: { room_id: room.id, search: "DEPLOY" }, headers: auth
      expect(json.map { |m| m["message"] }).to eq(["Deploy at noon", "deploy done"])
    end

    it "treats LIKE wildcards in a search as literal text" do
      create(:chat_message, room: room, message: "100% done")
      create(:chat_message, room: room, message: "1000 done")
      get "/api/messages", params: { room_id: room.id, search: "0%" }, headers: auth
      expect(json.map { |m| m["message"] }).to eq(["100% done"])
    end

    it "returns the most recent page when a room has many messages" do
      (Chat::Message::PAGE_SIZE + 5).times do |i|
        create(:chat_message, room: room, message: "m#{i}", created_at: (200 - i).minutes.ago)
      end
      get "/api/messages", params: { room_id: room.id }, headers: auth
      expect(json.length).to eq(Chat::Message::PAGE_SIZE)
      expect(json.first["message"]).to eq("m5")
      expect(json.last["message"]).to eq("m#{Chat::Message::PAGE_SIZE + 4}")
    end

    it "rejects posting to an unknown room" do
      post "/api/messages", params: { room_id: SecureRandom.uuid, message: "Hi" }, headers: auth, as: :json
      expect(response).to have_http_status(:not_found)
    end

    it "lets authors edit and delete their own messages" do
      message = create(:chat_message, room: room, author: user, message: "Draft")

      travel 1.second do
        put "/api/messages/#{message.id}", params: { message: "Final" }, headers: auth, as: :json
      end
      expect(response).to have_http_status(:ok)
      expect(json["message"]).to eq("Final")
      expect(Time.iso8601(json["updated_at"])).to be > Time.iso8601(json["created_at"])

      delete "/api/messages/#{message.id}", headers: auth
      expect(response).to have_http_status(:ok)
      expect(json["detail"]).to eq("Message deleted")
      expect(Chat::Message.exists?(message.id)).to be(false)
    end

    it "forbids editing or deleting another user's message" do
      message = create(:chat_message, room: room, message: "Theirs")

      put "/api/messages/#{message.id}", params: { message: "Mine now" }, headers: auth, as: :json
      expect(response).to have_http_status(:forbidden)
      delete "/api/messages/#{message.id}", headers: auth
      expect(response).to have_http_status(:forbidden)
      expect(message.reload.message).to eq("Theirs")
    end
  end
end
