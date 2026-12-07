require_relative "boot"
require "rails"
require "active_model/railtie"
require "active_job/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "action_view/railtie"
require "action_cable/engine"
Bundler.require(*Rails.groups)

module QuantaRetina
  class Application < Rails::Application
    config.load_defaults 7.1
    config.api_only = false
    config.autoload_lib(ignore: %w[assets tasks])
    config.generators.system_tests = nil
    config.active_record.primary_key = :uuid
    config.active_record.schema_format = :sql
    if Rails.env.production? && ENV["SECRET_KEY_BASE"].blank?
      raise "SECRET_KEY_BASE must be configured in production"
    end
    config.secret_key_base = ENV.fetch("SECRET_KEY_BASE", "development-secret-key-base-change-before-deploy-" + "x" * 40)
    config.hosts << "localhost"
    config.hosts << "127.0.0.1"
  end
end
