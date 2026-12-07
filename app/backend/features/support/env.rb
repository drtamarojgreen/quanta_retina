require "cucumber/rails"
require "rspec/expectations"
require "rspec/mocks"
require_relative "../../config/environment"
require "factory_bot"
World(FactoryBot::Syntax::Methods)
World(RSpec::Matchers)
World(ActiveSupport::Testing::TimeHelpers)
