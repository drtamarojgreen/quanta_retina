class ApplicationController < ActionController::Base
  include I18nLocale::Controller
  helper_method :current_user

  def current_user
    @current_user ||= User.find_by(id: session[:user_id]) if session[:user_id]
  end
end
