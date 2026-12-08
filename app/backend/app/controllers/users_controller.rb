class UsersController < ApplicationController
  skip_forgery_protection only: :create

  def create
    reset_session
    user = User.create!(email: params.require(:email).to_s.downcase,
                        password: params.require(:password).to_s,
                        role: "member")
    reset_session
    session[:user_id] = user.id
    render json: { id: user.id, email: user.email, role: user.role, csrfToken: form_authenticity_token }, status: :created
  rescue ActiveRecord::RecordInvalid => e
    render json: { error: e.record.errors.full_messages.join(", ") }, status: :unprocessable_content
  end
end
