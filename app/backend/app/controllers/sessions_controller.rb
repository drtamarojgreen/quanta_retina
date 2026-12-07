class SessionsController < ApplicationController
  skip_forgery_protection only: :create

  def create
    user = User.find_by(email: params[:email].to_s.downcase)
    if user&.authenticate(params[:password].to_s)
      reset_session
      session[:user_id] = user.id
      render json: { id: user.id, email: user.email, role: user.role, csrfToken: form_authenticity_token }
    else
      render json: { error: "Invalid email or password" }, status: :unauthorized
    end
  end

  def destroy
    reset_session
    head :no_content
  end
end
