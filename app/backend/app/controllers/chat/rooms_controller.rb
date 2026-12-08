module Chat
  class RoomsController < BaseController
    before_action :authenticate_chat_user!

    def index
      render json: Chat::Room.order(:created_at, :name).map(&:as_api_json)
    end
  end
end
