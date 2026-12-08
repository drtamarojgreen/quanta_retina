module Chat
  # JSON API for the team chat. Authenticates with a bearer token rather than the
  # cookie session used by the workflow designer, so CSRF protection does not apply.
  class BaseController < ActionController::API
    include I18nLocale::Controller
    wrap_parameters false

    rescue_from ActionController::ParameterMissing do |error|
      render_error(I18n.t("chat.missing_parameter", param: error.param), :unprocessable_content)
    end

    rescue_from ActiveRecord::RecordInvalid do |error|
      render_error(error.record.errors.full_messages.to_sentence, :unprocessable_content)
    end

    private

    attr_reader :current_chat_user

    def authenticate_chat_user!
      token = request.authorization.to_s[/\ABearer\s+(\S+)\z/, 1]
      return render_unauthorized(I18n.t("chat.not_authenticated")) if token.blank?

      @current_chat_user = Chat::User.from_api_token(token)
      render_unauthorized(I18n.t("chat.invalid_token")) unless @current_chat_user
    end

    def required_string(key)
      value = params[key]
      raise ActionController::ParameterMissing, key unless value.is_a?(String) && value.present?

      value
    end

    def render_unauthorized(detail)
      response.set_header("WWW-Authenticate", "Bearer")
      render_error(detail, :unauthorized)
    end

    def render_error(detail, status) = render(json: { detail: detail }, status: status)
  end
end
