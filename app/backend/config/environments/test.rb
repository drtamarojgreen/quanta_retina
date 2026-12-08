Rails.application.configure do
  config.enable_reloading = false
  config.eager_load = false
  config.consider_all_requests_local = true
  config.action_controller.perform_caching = false
  # Enabled per-example in spec/requests/csrf_protection_spec.rb.
  config.action_controller.allow_forgery_protection = false
  config.active_support.deprecation = :stderr
  config.active_record.maintain_test_schema = true
  # application.rb restricts hosts; request specs use the default integration host.
  config.hosts << "www.example.com"
end
