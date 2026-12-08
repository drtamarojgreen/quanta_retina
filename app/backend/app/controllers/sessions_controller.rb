class SessionsController < ApplicationController
  skip_forgery_protection only: :create

  def create
    user = User.find_by(email: params[:email].to_s.downcase)
    if user&.authenticate(params[:password].to_s)
      reset_session
      session[:user_id] = user.id
      render json: { id: user.id, email: user.email, role: user.role, csrfToken: form_authenticity_token }
    else
      render json: { error: I18n.t("sessions.invalid_credentials") }, status: :unauthorized
    end
  end

  # Lets a reloaded page recover the signed-in user and a CSRF token for its session.
  # 204 means there is no signed-in session.
  def show
    return head(:no_content) unless current_user

    render json: { id: current_user.id, email: current_user.email, role: current_user.role, csrfToken: form_authenticity_token }
  end

  def destroy
    reset_session
    head :no_content
  end
end
