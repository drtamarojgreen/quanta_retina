module Chat
  class SessionsController < BaseController
    def create
      user = Chat::User.find_by(user_code: required_string(:user_code).strip)
      return render_error(I18n.t("chat.user_code_not_found"), :not_found) unless user

      render json: { user_id: user.id, username: user.username, token: user.api_token }
    end
  end
end
