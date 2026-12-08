module Chat
  class MessagesController < BaseController
    before_action :authenticate_chat_user!

    def index
      messages = Chat::Message.recent_for_room(required_string(:room_id), search: params[:search].presence)
      render json: messages.map(&:as_api_json)
    end

    def create
      room = Chat::Room.find_by(id: required_string(:room_id))
      return render_error(I18n.t("chat.room_not_found"), :not_found) unless room

      message = room.messages.create!(author: current_chat_user, message: required_string(:message))
      render json: message.as_api_json
    end

    def update
      message = owned_message
      return render_error(I18n.t("chat.cannot_edit_message"), :forbidden) unless message

      message.update!(message: required_string(:message))
      render json: message.as_api_json
    end

    def destroy
      message = owned_message
      return render_error(I18n.t("chat.cannot_delete_message"), :forbidden) unless message

      message.destroy!
      render json: { detail: I18n.t("chat.message_deleted") }
    end

    private

    def owned_message = current_chat_user.messages.includes(:author).find_by(id: params[:id])
  end
end
