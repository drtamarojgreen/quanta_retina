# Scenarios live in tests/bdd/ rather than the Rails app's features/ directory, so tell
# cucumber-rails where the app is before it loads.
ENV["RAILS_ROOT"] ||= File.expand_path("../../../app/backend", __dir__)
require "cucumber/rails"
require "rspec/expectations"
require "rspec/mocks"
require File.expand_path("../../../app/backend/config/environment", __dir__)
require "factory_bot"
World(FactoryBot::Syntax::Methods)
World(RSpec::Matchers)
World(ActiveSupport::Testing::TimeHelpers)

# Each scenario runs in a transaction that is rolled back, so data never leaks between scenarios or runs.
Around do |_scenario, block|
  ActiveRecord::Base.transaction(joinable: false) do
    block.call
    raise ActiveRecord::Rollback
  end
end
