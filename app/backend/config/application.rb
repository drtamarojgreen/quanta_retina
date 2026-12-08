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
    # Production reads SECRET_KEY_BASE (checked above); development and test use the local
    # secret Rails generates in tmp/, so no secret is committed.
    # English and Spanish; the request's Accept-Language picks one (see I18nLocale).
    # Project payloads are JSON that compresses about eightfold (943 KB to 122 KB for 1,000 elements); the frontend proxy passes it through.
    config.middleware.use Rack::Deflater
    config.i18n.available_locales = %i[en es]
    config.i18n.default_locale = :en
    config.i18n.fallbacks = [:en]
    config.hosts << "localhost"
    config.hosts << "127.0.0.1"
  end
end
