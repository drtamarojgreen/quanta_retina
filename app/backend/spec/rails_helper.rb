ENV["RAILS_ENV"] ||= "test"
ENV["CHAT_REGISTRATION_TOKEN"] ||= "spec-registration-token"
require_relative "../config/environment"
abort("The Rails environment is running in production mode!") if Rails.env.production?
require "rspec/rails"
Dir[File.join(__dir__, "support/**/*.rb")].sort.each { |file| require file }
RSpec.configure do |config|
  config.use_transactional_fixtures = true
  config.infer_spec_type_from_file_location!
  config.include FactoryBot::Syntax::Methods
  config.include ActiveSupport::Testing::TimeHelpers
  # Random order surfaces specs that depend on one another (seed is printed; rerun with --seed).
  config.order = :random
  Kernel.srand config.seed
end
