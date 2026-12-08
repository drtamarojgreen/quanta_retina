module Chat
  class UsersController < BaseController
    def create
      username = required_string(:username)
      supplied_token = required_string(:registration_token)
      return render_error(I18n.t("chat.registration_closed"), :forbidden) unless Chat.registration_token
      unless ActiveSupport::SecurityUtils.secure_compare(supplied_token, Chat.registration_token)
        return render_error(I18n.t("chat.invalid_registration_token"), :forbidden)
      end

      render json: Chat::User.create!(username: username).as_api_json
    end
  end
end
